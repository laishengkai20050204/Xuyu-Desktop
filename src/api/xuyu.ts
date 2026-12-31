import type {
  AccountArtifact,
  ArtifactCard,
  BrowserFrameResult,
  BrowserStateDTO,
  ChatMessage,
  Conversation,
  ConversationSearchResult,
  ExecutionMode,
  FileAttachment,
  JSONValue,
  MCPImportResult,
  MCPServerItem,
  MCPTestResult,
  MemoryItem,
  MemoryListResponse,
  MemorySettings,
  ModelInfo,
  NotificationSettings,
  ProjectDetailResponse,
  ProjectItem,
  ProjectKnowledgeFile,
  ProjectMemoryItem,
  RunProgress,
  ScheduledTaskItem,
  ScheduleRunItem,
  SkillDetailItem,
  SkillItem,
  ThinkingEffort,
  TraceItem,
  UsageSummaryResponse,
  UserProfile,
  VoicesResponse,
  WorkspaceFileItem,
} from '../types/xuyu';
import { APIError, buildApiUrl, httpFetch, normalizeV2Base, parseErrorResponse } from './transport';

export interface TransferProgress {
  loaded: number;
  total: number;
  progress: number;
  speedBps: number;
}

class XhrFallbackError extends Error {
  constructor() {
    super('XHR_FALLBACK');
    this.name = 'XhrFallbackError';
  }
}

function makeProgressTracker(onProgress?: (p: TransferProgress) => void) {
  let lastEmit = 0;
  let lastTime = performance.now();
  let lastLoaded = 0;
  let smoothSpeed = 0;

  return (loaded: number, total: number, force = false) => {
    if (!onProgress) return;
    const now = performance.now();
    const dt = (now - lastTime) / 1000;
    if (dt >= 0.12) {
      const instSpeed = Math.max(0, (loaded - lastLoaded) / dt);
      smoothSpeed = smoothSpeed > 0 ? smoothSpeed * 0.6 + instSpeed * 0.4 : instSpeed;
      lastTime = now;
      lastLoaded = loaded;
    }
    if (!force && now - lastEmit < 80) return;
    lastEmit = now;
    const progress = total > 0 ? Math.min(1, Math.max(0, loaded / total)) : 0;
    onProgress({ loaded, total, progress, speedBps: smoothSpeed });
  };
}

function xhrTransfer(opts: {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: XMLHttpRequestBodyInit;
  responseType: 'json' | 'arraybuffer';
  uploadProgress?: (p: TransferProgress) => void;
  downloadProgress?: (p: TransferProgress) => void;
  totalHint?: number;
}): Promise<{ data: unknown; contentType: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(opts.method, opts.url, true);
    xhr.responseType = opts.responseType;
    for (const [k, v] of Object.entries(opts.headers)) {
      xhr.setRequestHeader(k, v);
    }

    const upTracker = makeProgressTracker(opts.uploadProgress);
    const downTracker = makeProgressTracker(opts.downloadProgress);

    if (opts.uploadProgress && xhr.upload) {
      xhr.upload.onprogress = (ev) => {
        const total = ev.lengthComputable && ev.total > 0 ? ev.total : opts.totalHint || 0;
        upTracker(ev.loaded, total, ev.loaded >= total && total > 0);
      };
    }
    if (opts.downloadProgress) {
      xhr.onprogress = (ev) => {
        const total = ev.lengthComputable && ev.total > 0 ? ev.total : opts.totalHint || 0;
        downTracker(ev.loaded, total, ev.loaded >= total && total > 0);
      };
    }

    xhr.onerror = () => reject(new XhrFallbackError());
    xhr.onabort = () => reject(new Error('传输已取消。'));
    xhr.onload = () => {
      const contentType = xhr.getResponseHeader('Content-Type') || 'application/octet-stream';
      if (xhr.status === 0) {
        reject(new XhrFallbackError());
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (opts.uploadProgress) {
          upTracker(opts.totalHint || 1, opts.totalHint || 1, true);
        }
        if (opts.downloadProgress) {
          const bytesLen =
            opts.responseType === 'arraybuffer' && xhr.response instanceof ArrayBuffer
              ? xhr.response.byteLength
              : opts.totalHint || 0;
          downTracker(bytesLen, bytesLen, true);
        }
        resolve({ data: xhr.response, contentType });
        return;
      }

      let message = '';
      try {
        if (opts.responseType === 'json' && xhr.response && typeof xhr.response === 'object') {
          message = (xhr.response as { error?: { message?: string } }).error?.message || '';
        } else if (opts.responseType === 'arraybuffer' && xhr.response instanceof ArrayBuffer) {
          const text = new TextDecoder('utf-8').decode(xhr.response);
          const parsed = JSON.parse(text) as { error?: { message?: string } };
          message = parsed?.error?.message || '';
        }
      } catch {
        // ignore parse errors
      }
      if (!message && xhr.status === 413) {
        message = '文件太大，超过服务器上传限制（最大 500 MB）。';
      }
      if (!message) {
        message = `请求失败（HTTP ${xhr.status}）`;
      }
      reject(new APIError(xhr.status, message));
    };

    xhr.send(opts.body);
  });
}

async function readFetchBytesWithProgress(
  res: Response,
  onProgress?: (p: TransferProgress) => void,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const contentType = res.headers.get('Content-Type') || 'application/octet-stream';
  const total = Number(res.headers.get('Content-Length') || 0) || 0;
  if (!onProgress || !res.body) {
    const bytes = new Uint8Array(await res.arrayBuffer());
    onProgress?.({ loaded: bytes.byteLength, total: total || bytes.byteLength, progress: 1, speedBps: 0 });
    return { bytes, contentType };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  const track = makeProgressTracker(onProgress);
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      track(loaded, total || 0, false);
    }
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  track(loaded, total || loaded, true);
  return { bytes: out, contentType };
}

export interface APICtx {
  baseURL: string;
  token: string;
  model: string;
  systemPrompt: string;
  effort: ThinkingEffort;
}

function authHeaders(ctx: Pick<APICtx, 'token'>, extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = {
    'X-Client-Device': 'desktop',
    ...extra,
  };
  const tok = ctx.token.trim();
  if (tok) {
    h.Authorization = `Bearer ${tok}`;
  }
  return h;
}

async function jsonRequest<T>(
  method: string,
  path: string,
  ctx: Pick<APICtx, 'baseURL' | 'token'>,
  body?: unknown,
  isPublic = false,
): Promise<T> {
  const url = buildApiUrl(ctx.baseURL, path);
  const headers = isPublic
    ? { 'Content-Type': 'application/json', 'X-Client-Device': 'desktop' }
    : authHeaders(ctx, { 'Content-Type': 'application/json' });
  const res = await httpFetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as T;
}

export interface RunPollResult {
  notModified?: boolean;
  etag?: string | null;
  status?: string;
  rev?: number;
  progress?: RunProgress;
  trace?: TraceItem[];
  artifacts?: FileAttachment[];
  cards?: ArtifactCard[];
  message?: ChatMessage | null;
  error?: string | null;
}

function normalizeConv(d: Partial<Conversation> & { id: string }): Conversation {
  return {
    id: d.id,
    title: d.title?.trim() || '新对话',
    model: d.model ?? null,
    updated_at: d.updated_at ?? Date.now() / 1000,
    running: Boolean(d.running),
    pinned: Boolean(d.pinned),
    project_id: d.project_id ? d.project_id : null,
    execution_mode: d.execution_mode === 'local' ? 'local' : 'cloud',
    local_cwd: d.local_cwd ?? '',
    preview: d.preview ?? '',
    messages: d.messages,
    loaded: d.loaded,
  };
}

function normalizeMsg(m: Partial<ChatMessage> & { id: string; role: ChatMessage['role'] }): ChatMessage {
  return {
    id: m.id,
    clientID: m.clientID ?? m.id,
    role: m.role,
    content: m.content ?? '',
    status: m.status ?? 'done',
    model: m.model ?? null,
    run_id: m.run_id ?? null,
    created_at: m.created_at ?? Date.now() / 1000,
    attachments: m.attachments ?? [],
    artifacts: m.artifacts ?? [],
    cards: m.cards ?? [],
    steps: m.steps ?? [],
    trace: m.trace ?? [],
    thinking: m.thinking ?? '',
    stats: m.stats ?? null,
    error: m.error ?? null,
    progress: m.progress ?? null,
  };
}

export const xuyuAPI = {
  // ==================== Health ====================
  async health(baseURL: string): Promise<{ ok: boolean; version?: string; multi_user?: boolean }> {
    const root = normalizeV2Base(baseURL);
    const res = await httpFetch(`${root}/health`, {
      method: 'GET',
      headers: { 'X-Client-Device': 'desktop' },
      cache: 'no-store',
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return (await res.json()) as { ok: boolean; version?: string; multi_user?: boolean };
  },

  // ==================== Auth ====================
  async login(baseURL: string, username: string, password: string): Promise<{ token: string; user: UserProfile }> {
    return jsonRequest('POST', '/auth/login', { baseURL, token: '' }, { username, password }, true);
  },

  async register(
    baseURL: string,
    username: string,
    password: string,
    name: string,
    invite_code: string,
  ): Promise<{ token: string; user: UserProfile }> {
    return jsonRequest(
      'POST',
      '/auth/register',
      { baseURL, token: '' },
      { username, password, name, invite_code },
      true,
    );
  },

  async me(baseURL: string, token: string): Promise<UserProfile> {
    const res = await jsonRequest<{ user: UserProfile }>('GET', '/me', { baseURL, token });
    return res.user;
  },

  async changePassword(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    old_password: string,
    new_password: string,
    rotate_token = false,
  ): Promise<{ token: string; user: UserProfile }> {
    return jsonRequest('POST', '/auth/password', ctx, { old_password, new_password, rotate_token });
  },

  async listModels(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<ModelInfo[]> {
    const res = await jsonRequest<{ data: ModelInfo[] }>('GET', '/models', ctx);
    return res.data || [];
  },

  // ==================== Conversations & Runs ====================
  async listConversations(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
  ): Promise<Conversation[]> {
    const res = await jsonRequest<{ data: (Partial<Conversation> & { id: string })[] }>(
      'GET',
      '/conversations',
      ctx,
    );
    return (res.data || []).map(normalizeConv);
  },

  async listConversationsIfModified(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    etag: string | null,
  ): Promise<{ conversations: Conversation[] | null; etag: string | null }> {
    const url = buildApiUrl(ctx.baseURL, '/conversations');
    const hdrs = authHeaders(ctx);
    if (etag) hdrs['If-None-Match'] = etag;
    const res = await httpFetch(url, { method: 'GET', headers: hdrs, cache: 'no-store' });
    if (res.status === 304) {
      return { conversations: null, etag: res.headers.get('etag') || etag };
    }
    if (!res.ok) throw await parseErrorResponse(res);
    const data = (await res.json()) as { data?: (Partial<Conversation> & { id: string })[] };
    return {
      conversations: (data.data || []).map(normalizeConv),
      etag: res.headers.get('etag') || etag,
    };
  },

  async pollMediaCommands(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    afterSeq: number,
  ): Promise<{ seq: number; commands: import('../types/xuyu').MediaCommand[] }> {
    return jsonRequest('GET', `/media/commands?after=${Math.max(0, afterSeq)}`, ctx);
  },

  async reportMediaState(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    state: {
      playing: boolean;
      title: string;
      artist: string;
      track_id: string;
      position: number;
      duration: number;
      volume: number;
      device?: string;
    },
  ): Promise<void> {
    try {
      await jsonRequest('POST', '/media/state', ctx, state);
    } catch {
      // ignore transient state report failures
    }
  },

  async getConversation(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<Conversation> {
    const res = await jsonRequest<{
      conversation: Partial<Conversation> & { id: string };
      messages: (Partial<ChatMessage> & { id: string; role: ChatMessage['role'] })[];
    }>('GET', `/conversations/${encodeURIComponent(id)}`, ctx);
    const messages = (res.messages || []).map(normalizeMsg);
    return {
      ...normalizeConv(res.conversation),
      messages,
      running: messages.some((m) => m.status === 'running' || m.status === 'queued'),
      loaded: true,
    };
  },

  async sendMessage(
    ctx: APICtx,
    params: {
      convId: string;
      text: string;
      attachments: string[];
      referencedArtifactIds?: string[];
      ephemeral?: boolean;
      parentConvId?: string | null;
      projectId?: string | null;
      executionMode?: ExecutionMode;
      localCwd?: string;
      voiceMode?: boolean;
    },
  ): Promise<{ conversation: Conversation; user_message: ChatMessage; assistant_message: ChatMessage }> {
    const res = await jsonRequest<{
      conversation: Partial<Conversation> & { id: string };
      user_message: Partial<ChatMessage> & { id: string; role: ChatMessage['role'] };
      assistant_message: Partial<ChatMessage> & { id: string; role: ChatMessage['role'] };
    }>('POST', `/conversations/${encodeURIComponent(params.convId)}/messages`, ctx, {
      text: params.text,
      model: ctx.model.trim(),
      system: ctx.systemPrompt.trim(),
      attachments: params.attachments,
      effort: ctx.effort,
      referenced_artifacts: params.referencedArtifactIds?.length ? params.referencedArtifactIds : undefined,
      client_device: 'desktop',
      ephemeral: params.ephemeral ? true : undefined,
      parent_conv_id: params.ephemeral && params.parentConvId ? params.parentConvId : undefined,
      project_id: params.projectId || undefined,
      execution_mode: params.executionMode === 'local' ? 'local' : undefined,
      local_cwd: params.executionMode === 'local' && params.localCwd ? params.localCwd : undefined,
      voice_mode: params.voiceMode ? true : undefined,
    });
    return {
      conversation: normalizeConv(res.conversation),
      user_message: normalizeMsg(res.user_message),
      assistant_message: normalizeMsg(res.assistant_message),
    };
  },

  async editAndResend(
    ctx: APICtx,
    convId: string,
    messageId: string,
    text: string,
  ): Promise<{ conversation: Conversation; user_message: ChatMessage; assistant_message: ChatMessage }> {
    const res = await jsonRequest<{
      conversation: Partial<Conversation> & { id: string };
      user_message: Partial<ChatMessage> & { id: string; role: ChatMessage['role'] };
      assistant_message: Partial<ChatMessage> & { id: string; role: ChatMessage['role'] };
    }>('POST', `/conversations/${encodeURIComponent(convId)}/edit-resend`, ctx, {
      message_id: messageId,
      text,
      model: ctx.model.trim(),
      system: ctx.systemPrompt.trim(),
      effort: ctx.effort,
      client_device: 'desktop',
    });
    return {
      conversation: normalizeConv(res.conversation),
      user_message: normalizeMsg(res.user_message),
      assistant_message: normalizeMsg(res.assistant_message),
    };
  },

  async pollRun(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    runId: string,
    etag?: string | null,
  ): Promise<RunPollResult> {
    const url = buildApiUrl(ctx.baseURL, `/runs/${encodeURIComponent(runId)}`);
    const headers = authHeaders(ctx, etag ? { 'If-None-Match': etag } : undefined);
    const res = await httpFetch(url, { method: 'GET', headers, cache: 'no-store' });
    if (res.status === 304) {
      return { notModified: true, etag };
    }
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const nextEtag = res.headers.get('ETag') || res.headers.get('etag');
    const dto = (await res.json()) as {
      status: string;
      rev?: number;
      progress?: RunProgress;
      trace?: TraceItem[];
      artifacts?: FileAttachment[];
      cards?: ArtifactCard[];
      message?: (Partial<ChatMessage> & { id: string; role: ChatMessage['role'] }) | null;
      error?: string | null;
    };
    return {
      notModified: false,
      etag: nextEtag,
      status: dto.status,
      rev: dto.rev,
      progress: dto.progress,
      trace: dto.trace ?? [],
      artifacts: dto.artifacts ?? [],
      cards: dto.cards ?? [],
      message: dto.message ? normalizeMsg(dto.message) : null,
      error: dto.error ?? null,
    };
  },

  async stopRun(ctx: Pick<APICtx, 'baseURL' | 'token'>, runId: string): Promise<void> {
    await jsonRequest('POST', `/runs/${encodeURIComponent(runId)}/stop`, ctx, {});
  },

  async recallRun(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    runId: string,
  ): Promise<{ ok: boolean; text?: string; user_msg_id?: string; asst_msg_id?: string }> {
    return jsonRequest('POST', `/runs/${encodeURIComponent(runId)}/recall`, ctx, {});
  },

  async sendNowRun(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    runId: string,
  ): Promise<{ ok: boolean; mode?: string }> {
    return jsonRequest('POST', `/runs/${encodeURIComponent(runId)}/send-now`, ctx, {});
  },

  async deleteConversation(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<void> {
    await jsonRequest('DELETE', `/conversations/${encodeURIComponent(id)}`, ctx);
  },

  async renameConversation(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string, title: string): Promise<void> {
    await jsonRequest('PATCH', `/conversations/${encodeURIComponent(id)}`, ctx, { title });
  },

  async setPinned(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string, pinned: boolean): Promise<void> {
    await jsonRequest('PATCH', `/conversations/${encodeURIComponent(id)}`, ctx, { pinned });
  },

  async setProject(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
    project_id: string | null,
  ): Promise<void> {
    await jsonRequest('PATCH', `/conversations/${encodeURIComponent(id)}`, ctx, {
      project_id: project_id ?? '',
    });
  },

  async searchConversations(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    q: string,
    limit = 20,
  ): Promise<ConversationSearchResult[]> {
    const res = await jsonRequest<{ data: ConversationSearchResult[] }>(
      'GET',
      `/search?q=${encodeURIComponent(q)}&limit=${limit}`,
      ctx,
    );
    return res.data || [];
  },

  // ==================== Files & Workspace ====================
  async uploadFile(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    file: File,
    convId?: string | null,
    onProgress?: (p: TransferProgress) => void,
  ): Promise<FileAttachment> {
    const url = buildApiUrl(ctx.baseURL, '/files');
    const extra: Record<string, string> = {
      'Content-Type': file.type || 'application/octet-stream',
      'X-Filename': encodeURIComponent(file.name || 'file'),
    };
    if (convId) extra['X-Conv-Id'] = convId;
    const headers = authHeaders(ctx, extra);

    if (typeof XMLHttpRequest !== 'undefined') {
      try {
        const { data } = await xhrTransfer({
          method: 'POST',
          url,
          headers,
          body: file,
          responseType: 'json',
          uploadProgress: onProgress,
          totalHint: file.size,
        });
        const dto = data as { file: FileAttachment };
        if (dto?.file) return dto.file;
      } catch (err) {
        if (!(err instanceof XhrFallbackError)) {
          throw err;
        }
      }
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await httpFetch(url, {
      method: 'POST',
      headers,
      body: bytes,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const dto = (await res.json()) as { file: FileAttachment };
    onProgress?.({ loaded: file.size, total: file.size, progress: 1, speedBps: 0 });
    return dto.file;
  },

  async downloadFileBytes(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    fileId: string,
    onProgress?: (p: TransferProgress) => void,
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const url = buildApiUrl(ctx.baseURL, `/files/${encodeURIComponent(fileId)}`);
    const headers = authHeaders(ctx);

    if (onProgress && typeof XMLHttpRequest !== 'undefined') {
      try {
        const { data, contentType } = await xhrTransfer({
          method: 'GET',
          url,
          headers,
          responseType: 'arraybuffer',
          downloadProgress: onProgress,
        });
        return { bytes: new Uint8Array(data as ArrayBuffer), contentType };
      } catch (err) {
        if (!(err instanceof XhrFallbackError)) throw err;
      }
    }

    const res = await httpFetch(url, { method: 'GET', headers });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return readFetchBytesWithProgress(res, onProgress);
  },

  async listWorkspaceFiles(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    convId: string,
  ): Promise<WorkspaceFileItem[]> {
    const res = await jsonRequest<{ data: WorkspaceFileItem[] }>(
      'GET',
      `/conversations/${encodeURIComponent(convId)}/workspace-files`,
      ctx,
    );
    return res.data || [];
  },

  async downloadWorkspaceFileBytes(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    convId: string,
    path: string,
    onProgress?: (p: TransferProgress) => void,
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const url = buildApiUrl(
      ctx.baseURL,
      `/conversations/${encodeURIComponent(convId)}/workspace-file?path=${encodeURIComponent(path)}`,
    );
    const headers = authHeaders(ctx);

    if (onProgress && typeof XMLHttpRequest !== 'undefined') {
      try {
        const { data, contentType } = await xhrTransfer({
          method: 'GET',
          url,
          headers,
          responseType: 'arraybuffer',
          downloadProgress: onProgress,
        });
        return { bytes: new Uint8Array(data as ArrayBuffer), contentType };
      } catch (err) {
        if (!(err instanceof XhrFallbackError)) throw err;
      }
    }

    const res = await httpFetch(url, { method: 'GET', headers });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return readFetchBytesWithProgress(res, onProgress);
  },

  // ==================== Artifacts ====================
  async syncArtifactState(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    artifactId: string,
    state: Record<string, JSONValue>,
  ): Promise<{ state_rev: number }> {
    return jsonRequest('PATCH', `/artifacts/${encodeURIComponent(artifactId)}/state`, ctx, { state });
  },

  async submitArtifact(
    ctx: APICtx,
    artifactId: string,
    state: Record<string, JSONValue>,
    summary?: string | null,
    convId?: string | null,
  ): Promise<{ conversation: Conversation; assistant_message: ChatMessage }> {
    const res = await jsonRequest<{
      conversation: Partial<Conversation> & { id: string };
      assistant_message: Partial<ChatMessage> & { id: string; role: ChatMessage['role'] };
    }>('POST', `/artifacts/${encodeURIComponent(artifactId)}/submit`, ctx, {
      state,
      summary: summary || undefined,
      model: ctx.model.trim(),
      system: ctx.systemPrompt.trim(),
      effort: ctx.effort,
      conv_id: convId || undefined,
      client_device: 'desktop',
    });
    return {
      conversation: normalizeConv(res.conversation),
      assistant_message: normalizeMsg(res.assistant_message),
    };
  },

  async promoteArtifact(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    artifactId: string,
    meta?: { title?: string; description?: string },
  ): Promise<AccountArtifact> {
    const res = await jsonRequest<{ artifact: AccountArtifact }>(
      'POST',
      `/artifacts/${encodeURIComponent(artifactId)}/promote`,
      ctx,
      meta || {},
    );
    return res.artifact;
  },

  async unpromoteArtifact(ctx: Pick<APICtx, 'baseURL' | 'token'>, artifactId: string): Promise<void> {
    await jsonRequest('POST', `/artifacts/${encodeURIComponent(artifactId)}/unpromote`, ctx, {});
  },

  async updateAccountArtifact(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    artifactId: string,
    patch: { title?: string; description?: string; icon?: string },
  ): Promise<AccountArtifact> {
    const res = await jsonRequest<{ artifact: AccountArtifact }>(
      'PATCH',
      `/account-artifacts/${encodeURIComponent(artifactId)}`,
      ctx,
      patch,
    );
    return res.artifact;
  },

  async exportLiveDoc(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    artifactId: string,
    format: 'docx' | 'md' | 'pdf' = 'docx',
  ): Promise<{ bytes: Uint8Array; filename: string; contentType: string }> {
    const url = buildApiUrl(
      ctx.baseURL,
      `/artifacts/${encodeURIComponent(artifactId)}/export?format=${encodeURIComponent(format)}`,
    );
    const res = await httpFetch(url, { method: 'GET', headers: authHeaders(ctx) });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename\*=UTF-8''([^;]+)/i);
    const filename = match ? decodeURIComponent(match[1]) : `document.${format}`;
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      filename,
      contentType: res.headers.get('Content-Type') || 'application/octet-stream',
    };
  },

  async listAccountArtifacts(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<AccountArtifact[]> {
    const res = await jsonRequest<{ data: AccountArtifact[] }>('GET', '/account-artifacts', ctx);
    return res.data || [];
  },

  async deleteAccountArtifact(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<void> {
    await jsonRequest('DELETE', `/account-artifacts/${encodeURIComponent(id)}`, ctx);
  },

  // ==================== Projects ====================
  async listProjects(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<ProjectItem[]> {
    const res = await jsonRequest<{ data: ProjectItem[] }>('GET', '/projects', ctx);
    return res.data || [];
  },

  async getProject(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<ProjectDetailResponse> {
    return jsonRequest('GET', `/projects/${encodeURIComponent(id)}`, ctx);
  },

  async createProject(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: { name: string; description?: string; instructions?: string; icon?: string },
  ): Promise<ProjectItem> {
    const res = await jsonRequest<{ project: ProjectItem }>('POST', '/projects', ctx, {
      name: payload.name,
      description: payload.description ?? '',
      instructions: payload.instructions ?? '',
      icon: payload.icon ?? 'folder',
    });
    return res.project;
  },

  async updateProject(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
    patch: {
      name?: string;
      description?: string;
      instructions?: string;
      icon?: string;
      pinned?: boolean;
      memory_enabled?: boolean;
    },
  ): Promise<ProjectItem> {
    const res = await jsonRequest<{ project: ProjectItem }>(
      'PATCH',
      `/projects/${encodeURIComponent(id)}`,
      ctx,
      patch,
    );
    return res.project;
  },

  async deleteProject(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<void> {
    await jsonRequest('DELETE', `/projects/${encodeURIComponent(id)}`, ctx);
  },

  async addProjectFile(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    projectId: string,
    payload: { title: string; content: string; mime?: string },
  ): Promise<ProjectKnowledgeFile> {
    const res = await jsonRequest<{ file: ProjectKnowledgeFile }>(
      'POST',
      `/projects/${encodeURIComponent(projectId)}/files`,
      ctx,
      { title: payload.title, content: payload.content, mime: payload.mime ?? 'text/plain' },
    );
    return res.file;
  },

  async deleteProjectFile(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    projectId: string,
    fileId: string,
  ): Promise<void> {
    await jsonRequest(
      'DELETE',
      `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`,
      ctx,
    );
  },

  async addProjectMemory(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    projectId: string,
    content: string,
    pinned = false,
  ): Promise<ProjectMemoryItem> {
    const res = await jsonRequest<{ memory: ProjectMemoryItem }>(
      'POST',
      `/projects/${encodeURIComponent(projectId)}/memories`,
      ctx,
      { content, pinned },
    );
    return res.memory;
  },

  async updateProjectMemory(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    projectId: string,
    memoryId: string,
    patch: { content?: string; pinned?: boolean },
  ): Promise<ProjectMemoryItem> {
    const res = await jsonRequest<{ memory: ProjectMemoryItem }>(
      'PATCH',
      `/projects/${encodeURIComponent(projectId)}/memories/${encodeURIComponent(memoryId)}`,
      ctx,
      patch,
    );
    return res.memory;
  },

  async deleteProjectMemory(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    projectId: string,
    memoryId: string,
  ): Promise<void> {
    await jsonRequest(
      'DELETE',
      `/projects/${encodeURIComponent(projectId)}/memories/${encodeURIComponent(memoryId)}`,
      ctx,
    );
  },

  async clearProjectMemories(ctx: Pick<APICtx, 'baseURL' | 'token'>, projectId: string): Promise<void> {
    await jsonRequest('POST', `/projects/${encodeURIComponent(projectId)}/memories/clear`, ctx, {});
  },

  // ==================== Memories ====================
  async listMemories(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    q = '',
    category = '',
  ): Promise<MemoryListResponse> {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (category.trim() && category !== 'all') params.set('category', category.trim());
    const qs = params.toString();
    return jsonRequest('GET', qs ? `/memories?${qs}` : '/memories', ctx);
  },

  async createMemory(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    content: string,
    category: string,
    pinned = false,
  ): Promise<MemoryItem> {
    const res = await jsonRequest<{ memory: MemoryItem }>('POST', '/memories', ctx, {
      content,
      category,
      pinned,
    });
    return res.memory;
  },

  async updateMemory(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
    patch: { content?: string; category?: string; pinned?: boolean },
  ): Promise<MemoryItem> {
    const res = await jsonRequest<{ memory: MemoryItem }>(
      'PATCH',
      `/memories/${encodeURIComponent(id)}`,
      ctx,
      patch,
    );
    return res.memory;
  },

  async deleteMemory(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<void> {
    await jsonRequest('DELETE', `/memories/${encodeURIComponent(id)}`, ctx);
  },

  async clearMemories(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<void> {
    await jsonRequest('DELETE', '/memories', ctx);
  },

  async updateMemorySettings(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    patch: { enabled?: boolean; auto_save?: boolean },
  ): Promise<MemorySettings> {
    const res = await jsonRequest<{ settings: MemorySettings }>('PATCH', '/memories/settings', ctx, patch);
    return res.settings;
  },

  async extractMemories(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    convId?: string | null,
    force = true,
  ): Promise<{ ok: boolean; added?: number; updated?: number; skipped?: number; message?: string }> {
    return jsonRequest('POST', '/memories/extract', ctx, { conv_id: convId || '', force });
  },

  // ==================== Skills ====================
  async listSkills(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<SkillItem[]> {
    const res = await jsonRequest<{ data: SkillItem[] }>('GET', '/skills', ctx);
    return res.data || [];
  },

  async getSkill(ctx: Pick<APICtx, 'baseURL' | 'token'>, name: string): Promise<SkillDetailItem> {
    const res = await jsonRequest<{ skill: SkillDetailItem }>(
      'GET',
      `/skills/${encodeURIComponent(name)}`,
      ctx,
    );
    return res.skill;
  },

  async toggleSkill(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    name: string,
    enabled: boolean,
  ): Promise<SkillDetailItem> {
    const res = await jsonRequest<{ skill: SkillDetailItem }>(
      'PATCH',
      `/skills/${encodeURIComponent(name)}`,
      ctx,
      { enabled },
    );
    return res.skill;
  },

  async saveSkill(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: {
      name: string;
      description: string;
      content: string;
      aliases?: string;
      requires_full?: boolean;
      enabled?: boolean;
    },
  ): Promise<{ ok: boolean; message?: string; skill?: SkillItem }> {
    return jsonRequest('POST', '/skills', ctx, {
      name: payload.name,
      description: payload.description,
      content: payload.content,
      aliases: payload.aliases ?? '',
      requires_full: payload.requires_full ?? false,
      enabled: payload.enabled ?? true,
    });
  },

  async deleteSkill(ctx: Pick<APICtx, 'baseURL' | 'token'>, name: string): Promise<void> {
    await jsonRequest('DELETE', `/skills/${encodeURIComponent(name)}`, ctx);
  },

  // ==================== MCP ====================
  async listMCP(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<{ servers: MCPServerItem[]; allow_stdio: boolean }> {
    const res = await jsonRequest<{ data: MCPServerItem[]; allow_stdio?: boolean }>('GET', '/mcp', ctx);
    return { servers: res.data || [], allow_stdio: Boolean(res.allow_stdio) };
  },

  async createMCP(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: {
      name: string;
      transport: string;
      url?: string;
      headers?: Record<string, string>;
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      enabled?: boolean;
      oauth_client_id?: string;
      oauth_client_secret?: string;
      oauth_scope?: string;
    },
  ): Promise<MCPServerItem> {
    const res = await jsonRequest<{ server: MCPServerItem }>('POST', '/mcp', ctx, payload);
    return res.server;
  },

  async updateMCP(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
    payload: {
      name?: string;
      transport?: string;
      url?: string;
      headers?: Record<string, string>;
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      enabled?: boolean;
      oauth_client_id?: string;
      oauth_client_secret?: string;
      oauth_scope?: string;
    },
  ): Promise<MCPServerItem> {
    const res = await jsonRequest<{ server: MCPServerItem }>(
      'PATCH',
      `/mcp/${encodeURIComponent(id)}`,
      ctx,
      payload,
    );
    return res.server;
  },

  async deleteMCP(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<void> {
    await jsonRequest('DELETE', `/mcp/${encodeURIComponent(id)}`, ctx);
  },

  async importMCPJSON(ctx: Pick<APICtx, 'baseURL' | 'token'>, json: string): Promise<MCPImportResult> {
    return jsonRequest('POST', '/mcp/import', ctx, { json });
  },

  async testMCP(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<MCPTestResult> {
    return jsonRequest('POST', `/mcp/${encodeURIComponent(id)}/test`, ctx, {});
  },

  async testMCPDraft(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: {
      name?: string;
      transport: string;
      url?: string;
      headers?: Record<string, string>;
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      enabled?: boolean;
    },
  ): Promise<MCPTestResult> {
    return jsonRequest('POST', '/mcp/test', ctx, payload);
  },

  async startMCPOAuth(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
  ): Promise<{ authorize_url: string; redirect_uri?: string }> {
    const publicBase = normalizeV2Base(ctx.baseURL);
    return jsonRequest('POST', `/mcp/${encodeURIComponent(id)}/oauth/start`, ctx, {
      public_api_base: publicBase,
    });
  },

  async revokeMCPOAuth(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<MCPServerItem> {
    const res = await jsonRequest<{ server: MCPServerItem }>(
      'POST',
      `/mcp/${encodeURIComponent(id)}/oauth/revoke`,
      ctx,
      {},
    );
    return res.server;
  },

  // ==================== Schedules ====================
  async listSchedules(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<ScheduledTaskItem[]> {
    const res = await jsonRequest<{ data: ScheduledTaskItem[] }>('GET', '/schedules', ctx);
    return res.data || [];
  },

  async createSchedule(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: {
      name: string;
      prompt: string;
      schedule_kind: string;
      time_spec: string;
      model: string;
      enabled?: boolean;
    },
  ): Promise<ScheduledTaskItem> {
    const res = await jsonRequest<{ schedule: ScheduledTaskItem }>('POST', '/schedules', ctx, {
      ...payload,
      enabled: payload.enabled ?? true,
    });
    return res.schedule;
  },

  async updateSchedule(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
    patch: {
      name?: string;
      prompt?: string;
      schedule_kind?: string;
      time_spec?: string;
      model?: string;
      enabled?: boolean;
    },
  ): Promise<ScheduledTaskItem> {
    const res = await jsonRequest<{ schedule: ScheduledTaskItem }>(
      'PATCH',
      `/schedules/${encodeURIComponent(id)}`,
      ctx,
      patch,
    );
    return res.schedule;
  },

  async deleteSchedule(ctx: Pick<APICtx, 'baseURL' | 'token'>, id: string): Promise<void> {
    await jsonRequest('DELETE', `/schedules/${encodeURIComponent(id)}`, ctx);
  },

  async runScheduleNow(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
  ): Promise<{ ok: boolean; conv_id?: string | null }> {
    return jsonRequest('POST', `/schedules/${encodeURIComponent(id)}/run`, ctx, {});
  },

  async listScheduleRuns(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    id: string,
    limit = 15,
  ): Promise<ScheduleRunItem[]> {
    const res = await jsonRequest<{ data: ScheduleRunItem[] }>(
      'GET',
      `/schedules/${encodeURIComponent(id)}/runs?limit=${limit}`,
      ctx,
    );
    return res.data || [];
  },

  // ==================== Cloud Browser ====================
  async browserState(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    tabId?: string | null,
  ): Promise<BrowserStateDTO> {
    const qs = tabId ? `?tab_id=${encodeURIComponent(tabId)}` : '';
    const url = buildApiUrl(ctx.baseURL, `/browser/state${qs}`);
    const res = await httpFetch(url, { method: 'GET', headers: authHeaders(ctx), cache: 'no-store' });
    if (res.status === 503) {
      try {
        return (await res.json()) as BrowserStateDTO;
      } catch {
        return { available: false, error: '云浏览器暂不可用。' };
      }
    }
    if (!res.ok) throw await parseErrorResponse(res);
    return (await res.json()) as BrowserStateDTO;
  },

  async browserFrame(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    tabId?: string | null,
    lastSeq = 0,
  ): Promise<BrowserFrameResult> {
    const params = new URLSearchParams();
    if (tabId) params.set('tab_id', tabId);
    if (lastSeq > 0) params.set('seq', String(lastSeq));
    const qs = params.toString();
    const url = buildApiUrl(ctx.baseURL, qs ? `/browser/frame?${qs}` : '/browser/frame');
    const headers = authHeaders(ctx, lastSeq > 0 ? { 'If-None-Match': `"cb-${lastSeq}"` } : undefined);
    const res = await httpFetch(url, { method: 'GET', headers, cache: 'no-store' });
    const seq = Number(res.headers.get('X-Frame-Seq') || lastSeq) || lastSeq;
    const width = Number(res.headers.get('X-Frame-Width') || 1280) || 1280;
    const height = Number(res.headers.get('X-Frame-Height') || 720) || 720;
    const rawUrl = res.headers.get('X-Page-URL');
    const rawTitle = res.headers.get('X-Page-Title');
    const pageUrl = rawUrl ? decodeURIComponent(rawUrl) : null;
    const pageTitle = rawTitle ? decodeURIComponent(rawTitle) : null;
    const activeTab = res.headers.get('X-Tab-Id');

    if (res.status === 304) {
      return { notModified: true, url: pageUrl, title: pageTitle, tabId: activeTab, seq, width, height };
    }
    if (!res.ok) throw await parseErrorResponse(res);
    const bytes = new Uint8Array(await res.arrayBuffer());
    return {
      notModified: false,
      bytes,
      contentType: res.headers.get('Content-Type') || 'image/jpeg',
      url: pageUrl,
      title: pageTitle,
      tabId: activeTab,
      seq,
      width,
      height,
    };
  },

  async browserAction(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: Record<string, unknown>,
  ): Promise<BrowserStateDTO> {
    const url = buildApiUrl(ctx.baseURL, '/browser/action');
    const res = await httpFetch(url, {
      method: 'POST',
      headers: authHeaders(ctx, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (res.status === 503) {
      try {
        return (await res.json()) as BrowserStateDTO;
      } catch {
        return { available: false, error: '云浏览器暂不可用。' };
      }
    }
    if (!res.ok) throw await parseErrorResponse(res);
    return (await res.json()) as BrowserStateDTO;
  },

  // ==================== Usage & Budget ====================
  async getUsageSummary(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    days = 30,
  ): Promise<UsageSummaryResponse> {
    return jsonRequest('GET', `/usage?days=${days}`, ctx);
  },

  async updateUsageBudget(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: { weekly_limit_usd?: number; enforced?: boolean; modelflare_group?: string },
  ): Promise<UsageSummaryResponse> {
    return jsonRequest('PATCH', '/usage/budget', ctx, payload);
  },

  // ==================== Notifications (Bark) ====================
  async getNotifications(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<NotificationSettings> {
    const res = await jsonRequest<{ notifications: NotificationSettings }>('GET', '/notifications', ctx);
    return res.notifications;
  },

  async updateNotifications(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    settings: NotificationSettings,
  ): Promise<NotificationSettings> {
    const res = await jsonRequest<{ notifications: NotificationSettings }>('PATCH', '/notifications', ctx, settings);
    return res.notifications;
  },

  async testNotification(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    bark_url: string,
    bark_group: string,
  ): Promise<{ ok: boolean; bark_url?: string }> {
    return jsonRequest('POST', '/notifications/test', ctx, { bark_url, bark_group });
  },

  // ==================== Speech Transcription ====================
  async transcribeAudio(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    wavBytes: Uint8Array,
    mime = 'audio/wav',
    hint = '',
  ): Promise<string> {
    const url = buildApiUrl(ctx.baseURL, '/audio/transcribe');
    const extra: Record<string, string> = { 'Content-Type': mime };
    const cleanHint = hint.trim().slice(0, 180);
    if (cleanHint) extra['X-Speech-Hint'] = encodeURIComponent(cleanHint);
    const res = await httpFetch(url, {
      method: 'POST',
      headers: authHeaders(ctx, extra),
      body: wavBytes,
    });
    if (!res.ok) throw await parseErrorResponse(res);
    const dto = (await res.json()) as { text?: string };
    return (dto.text || '').trim();
  },

  async listVoices(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<VoicesResponse> {
    return jsonRequest('GET', '/audio/voices', ctx);
  },

  async synthesizeTTS(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    params: { text: string; voice?: string; rate?: number; format?: 'mp3' | 'wav' | 'pcm' },
  ): Promise<ArrayBuffer> {
    const url = buildApiUrl(ctx.baseURL, '/audio/tts');
    const res = await httpFetch(url, {
      method: 'POST',
      headers: authHeaders(ctx, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    });
    if (!res.ok) throw await parseErrorResponse(res);
    return res.arrayBuffer();
  },

  async streamRunVoice(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    runId: string,
    opts: {
      voice?: string;
      rate?: number;
      signal?: AbortSignal;
      onMeta?: (meta: { sample_rate: number; voice: string; tts_enabled?: boolean }) => void;
      onProgress?: (label: string, stepCount: number) => void;
      onText?: (delta: string, full: string) => void;
      onAudioPCM?: (pcm: Int16Array, sampleRate: number, seq: number) => void;
      onMedia?: (commands: import('../types/xuyu').MediaCommand[]) => void;
      onDone?: (payload: { status: string; content: string; error?: string | null }) => void;
      onError?: (message: string) => void;
    },
  ): Promise<void> {
    const qs = new URLSearchParams();
    if (opts.voice) qs.set('voice', opts.voice);
    if (typeof opts.rate === 'number') qs.set('rate', String(opts.rate));
    const url = buildApiUrl(ctx.baseURL, `/runs/${encodeURIComponent(runId)}/voice-stream${qs.toString() ? `?${qs.toString()}` : ''}`);
    const res = await window.fetch(url, {
      method: 'GET',
      headers: authHeaders(ctx, { Accept: 'text/event-stream' }),
      signal: opts.signal,
    });
    if (!res.ok) throw await parseErrorResponse(res);
    if (!res.body) throw new Error('浏览器不支持流式语音响应。');

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buf = '';

    const dispatchBlock = (block: string) => {
      if (!block.trim()) return;
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const rawLine of block.split('\n')) {
        const line = rawLine.replace(/\r$/, '');
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) return;
      const dataStr = dataLines.join('\n');
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(dataStr) as Record<string, unknown>;
      } catch {
        return;
      }

      if (eventName === 'meta') {
        opts.onMeta?.({
          sample_rate: Number(obj.sample_rate) || 24000,
          voice: String(obj.voice || ''),
          tts_enabled: typeof obj.tts_enabled === 'boolean' ? obj.tts_enabled : undefined,
        });
      } else if (eventName === 'progress') {
        opts.onProgress?.(String(obj.label || ''), Number(obj.step_count) || 0);
      } else if (eventName === 'text') {
        opts.onText?.(String(obj.delta || ''), String(obj.full || ''));
      } else if (eventName === 'audio') {
        const b64 = String(obj.b64 || '');
        if (!b64) return;
        const bin = atob(b64);
        const usableLen = bin.length - (bin.length % 2);
        const bytes = new Uint8Array(usableLen);
        for (let i = 0; i < usableLen; i++) bytes[i] = bin.charCodeAt(i);
        const pcm = new Int16Array(bytes.buffer);
        opts.onAudioPCM?.(pcm, Number(obj.sample_rate) || 24000, Number(obj.seq) || 0);
      } else if (eventName === 'media') {
        const cmds = obj.commands;
        if (Array.isArray(cmds) && cmds.length > 0) {
          opts.onMedia?.(cmds as import('../types/xuyu').MediaCommand[]);
        }
      } else if (eventName === 'done') {
        opts.onDone?.({
          status: String(obj.status || 'done'),
          content: String(obj.content || ''),
          error: obj.error ? String(obj.error) : null,
        });
      } else if (eventName === 'error') {
        opts.onError?.(String(obj.message || '语音流异常'));
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        buf = buf.replace(/\r\n/g, '\n');
        let idx = buf.indexOf('\n\n');
        while (idx !== -1) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          dispatchBlock(block);
          idx = buf.indexOf('\n\n');
        }
      }
      if (buf.trim()) dispatchBlock(buf);
    } finally {
      reader.releaseLock();
    }
  },

  // ==================== Local PC Bridge ====================
  async localBridgeStatus(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
  ): Promise<{
    online: boolean;
    bridge_id: string;
    device_name: string;
    os: string;
    home_dir: string;
    last_seen: number;
  }> {
    return jsonRequest('GET', '/local-bridge/status', ctx);
  },

  async localBridgeRegister(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: { bridge_id?: string; device_name: string; os: string; home_dir: string },
  ): Promise<{
    bridge_id: string;
    device_name: string;
    os: string;
    home_dir: string;
    online: boolean;
  }> {
    return jsonRequest('POST', '/local-bridge/register', ctx, payload);
  },

  async localBridgePoll(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    bridgeId: string,
    waitSec = 25,
  ): Promise<{
    notFound?: boolean;
    calls?: Array<{
      call_id: string;
      tool: string;
      args?: Record<string, unknown>;
      default_cwd?: string;
    }>;
  }> {
    const url = buildApiUrl(
      ctx.baseURL,
      `/local-bridge/poll?bridge_id=${encodeURIComponent(bridgeId)}&wait=${waitSec}`,
    );
    const res = await httpFetch(url, {
      method: 'GET',
      headers: authHeaders(ctx),
      cache: 'no-store',
    });
    if (res.status === 404) {
      return { notFound: true };
    }
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const dto = (await res.json()) as {
      calls?: Array<{
        call_id: string;
        tool: string;
        args?: Record<string, unknown>;
        default_cwd?: string;
      }>;
    };
    return { calls: dto.calls || [] };
  },

  async localBridgeResult(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    payload: { bridge_id: string; call_id: string; ok: boolean; output: string },
  ): Promise<{ ok: boolean }> {
    return jsonRequest('POST', '/local-bridge/result', ctx, payload);
  },
};
