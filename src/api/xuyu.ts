import type {
  AccountArtifact,
  ArtifactCard,
  ChatMessage,
  Conversation,
  ConversationSearchResult,
  FileAttachment,
  JSONValue,
  ModelInfo,
  ProjectSummary,
  RunProgress,
  ThinkingEffort,
  TraceItem,
  UserProfile,
  WorkspaceFileItem,
} from '../types/xuyu';
import { buildApiUrl, httpFetch, parseErrorResponse } from './transport';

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

  async listConversations(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<Conversation[]> {
    const res = await jsonRequest<{ data: (Partial<Conversation> & { id: string })[] }>(
      'GET',
      '/conversations',
      ctx,
    );
    return (res.data || []).map(normalizeConv);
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

  async uploadFile(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    file: File,
    convId?: string | null,
  ): Promise<FileAttachment> {
    const url = buildApiUrl(ctx.baseURL, '/files');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extra: Record<string, string> = {
      'Content-Type': file.type || 'application/octet-stream',
      'X-Filename': encodeURIComponent(file.name || 'file'),
    };
    if (convId) extra['X-Conv-Id'] = convId;
    const res = await httpFetch(url, {
      method: 'POST',
      headers: authHeaders(ctx, extra),
      body: bytes,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const dto = (await res.json()) as { file: FileAttachment };
    return dto.file;
  },

  async downloadFileBytes(
    ctx: Pick<APICtx, 'baseURL' | 'token'>,
    fileId: string,
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const url = buildApiUrl(ctx.baseURL, `/files/${encodeURIComponent(fileId)}`);
    const res = await httpFetch(url, {
      method: 'GET',
      headers: authHeaders(ctx),
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const buf = await res.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      contentType: res.headers.get('Content-Type') || 'application/octet-stream',
    };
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
  ): Promise<{ bytes: Uint8Array; contentType: string }> {
    const url = buildApiUrl(
      ctx.baseURL,
      `/conversations/${encodeURIComponent(convId)}/workspace-file?path=${encodeURIComponent(path)}`,
    );
    const res = await httpFetch(url, {
      method: 'GET',
      headers: authHeaders(ctx),
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const buf = await res.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      contentType: res.headers.get('Content-Type') || 'application/octet-stream',
    };
  },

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

  async listProjects(ctx: Pick<APICtx, 'baseURL' | 'token'>): Promise<ProjectSummary[]> {
    const res = await jsonRequest<{ data: ProjectSummary[] }>('GET', '/projects', ctx);
    return res.data || [];
  },
};
