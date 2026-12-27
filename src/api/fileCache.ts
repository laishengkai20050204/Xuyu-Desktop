import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { isTauriRuntime } from './transport';
import { xuyuAPI } from './xuyu';

const blobUrlCache = new Map<string, string>();
const textCache = new Map<string, string>();
const inflightBlob = new Map<string, Promise<string>>();
const inflightText = new Map<string, Promise<string>>();

export function clearFileCache(): void {
  for (const url of blobUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  blobUrlCache.clear();
  textCache.clear();
  inflightBlob.clear();
  inflightText.clear();
}

export async function getAuthenticatedBlobUrl(
  baseURL: string,
  token: string,
  fileId: string,
  rev = 1,
  mimeHint?: string,
): Promise<string> {
  const key = `${fileId}:${rev}`;
  const cached = blobUrlCache.get(key);
  if (cached) return cached;

  const pending = inflightBlob.get(key);
  if (pending) return pending;

  const task = xuyuAPI
    .downloadFileBytes({ baseURL, token }, fileId)
    .then(({ bytes, contentType }) => {
      const mime = mimeHint || contentType || 'application/octet-stream';
      const copy = new Uint8Array(bytes);
      const url = URL.createObjectURL(new Blob([copy], { type: mime }));
      blobUrlCache.set(key, url);
      inflightBlob.delete(key);
      return url;
    })
    .catch((err) => {
      inflightBlob.delete(key);
      throw err;
    });

  inflightBlob.set(key, task);
  return task;
}

export async function getAuthenticatedText(
  baseURL: string,
  token: string,
  fileId: string,
  rev = 1,
): Promise<string> {
  const key = `${fileId}:${rev}`;
  const cached = textCache.get(key);
  if (cached !== undefined) return cached;

  const pending = inflightText.get(key);
  if (pending) return pending;

  const task = xuyuAPI
    .downloadFileBytes({ baseURL, token }, fileId)
    .then(({ bytes }) => {
      const decoded = new TextDecoder('utf-8').decode(bytes);
      textCache.set(key, decoded);
      inflightText.delete(key);
      return decoded;
    })
    .catch((err) => {
      inflightText.delete(key);
      throw err;
    });

  inflightText.set(key, task);
  return task;
}

export async function getWorkspaceBlobUrl(
  baseURL: string,
  token: string,
  convId: string,
  path: string,
  mtime: number,
  mimeHint?: string,
): Promise<string> {
  const key = `ws:${convId}:${path}:${mtime}`;
  const cached = blobUrlCache.get(key);
  if (cached) return cached;
  const { bytes, contentType } = await xuyuAPI.downloadWorkspaceFileBytes({ baseURL, token }, convId, path);
  const copy = new Uint8Array(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mimeHint || contentType || 'application/octet-stream' }));
  blobUrlCache.set(key, url);
  return url;
}

export async function getWorkspaceText(
  baseURL: string,
  token: string,
  convId: string,
  path: string,
  mtime: number,
): Promise<string> {
  const key = `ws-txt:${convId}:${path}:${mtime}`;
  const cached = textCache.get(key);
  if (cached !== undefined) return cached;
  const { bytes } = await xuyuAPI.downloadWorkspaceFileBytes({ baseURL, token }, convId, path);
  const decoded = new TextDecoder('utf-8').decode(bytes);
  textCache.set(key, decoded);
  return decoded;
}

export async function saveBytesToDisk(bytes: Uint8Array, filename: string, mime = 'application/octet-stream'): Promise<boolean> {
  if (isTauriRuntime()) {
    const extMatch = filename.match(/\.([a-zA-Z0-9]+)$/);
    const selected = await save({
      defaultPath: filename,
      filters: extMatch ? [{ name: extMatch[1].toUpperCase(), extensions: [extMatch[1]] }] : undefined,
    });
    if (!selected) return false;
    await writeFile(selected, bytes);
    return true;
  }

  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
