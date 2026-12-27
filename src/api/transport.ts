import { fetch as tauriFetch } from '@tauri-apps/plugin-http';

export const DEFAULT_SERVER = 'https://xuyu.laiapi.cn:8443/api/v1';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * 与 Xuyu-iOS APIConfig.v1Root 保持一致：支持裸域名、/api、/api/v1 或 /v1/chat/completions
 */
export function normalizeV2Base(baseURL: string): string {
  let s = (baseURL || '').trim();
  if (!s) throw new Error('服务器地址未配置。');
  if (!/^https?:\/\//i.test(s)) {
    s = `https://${s}`;
  }
  while (s.endsWith('/')) s = s.slice(0, -1);
  if (s.endsWith('/chat/completions')) {
    s = s.slice(0, -'/chat/completions'.length);
  }
  if (s.endsWith('/v1')) {
    s = s.slice(0, -3);
  }
  return s;
}

export function buildApiUrl(baseURL: string, path: string): string {
  const root = normalizeV2Base(baseURL);
  const suffix = path.startsWith('/v2/') ? path : `/v2${path.startsWith('/') ? '' : '/'}${path}`;
  return `${root}${suffix}`;
}

export function formatError(err: unknown, fallback = '连接失败，请检查网络或服务器地址。'): string {
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === 'object' && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim()) return m.trim();
  }
  return fallback;
}

export async function httpFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    if (isTauriRuntime()) {
      return await tauriFetch(input, init);
    }
    return await window.fetch(input, init);
  } catch (err) {
    throw new Error(formatError(err));
  }
}

export class APIError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'APIError';
    this.status = status;
  }
}

export async function parseErrorResponse(res: Response): Promise<APIError> {
  const text = await res.text().catch(() => '');
  let message = '';
  try {
    const obj = JSON.parse(text) as { error?: { message?: string } };
    message = obj?.error?.message || '';
  } catch {
    // ignore json parse error
  }
  if (!message && res.status === 413) {
    message = '文件太大，超过服务器上传限制（最大 500 MB）。';
  }
  if (!message) {
    const cleanText = text.trim().startsWith('<')
      ? text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      : text.trim();
    message = cleanText
      ? `请求失败（HTTP ${res.status}）：${cleanText.slice(0, 200)}`
      : `请求失败（HTTP ${res.status}）`;
  }
  return new APIError(res.status, message);
}
