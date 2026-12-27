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

export async function httpFetch(input: string, init?: RequestInit): Promise<Response> {
  if (isTauriRuntime()) {
    return tauriFetch(input, init);
  }
  return window.fetch(input, init);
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
  if (!message) {
    message = text ? `请求失败（HTTP ${res.status}）：${text.slice(0, 200)}` : `请求失败（HTTP ${res.status}）`;
  }
  return new APIError(res.status, message);
}
