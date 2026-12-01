import { File, Paths } from 'expo-file-system';
import { Alert } from 'react-native';

import { apiUrl, authHeaders, fileUrl } from './api';

// Small in-memory hand-over for the HTML preview sheet (HTML can be too large for route params).
let pendingHtml: { title: string; html: string } | null = null;
export function setPreviewHtml(v: { title: string; html: string }) {
  pendingHtml = v;
}
export function takePreviewHtml() {
  return pendingHtml;
}

async function download(id: string, name: string) {
  const safe = name.replace(/[^\w.\- ]+/g, '_') || 'datei';
  const target = new File(Paths.cache, `${id}-${safe}`);
  if (target.exists) return target;
  return File.downloadFileAsync(fileUrl(id, true), target, { headers: authHeaders(), idempotent: true });
}

/** Downloads a BibuWork file and opens it in the native Quick Look preview. */
export async function openFile(id: string, name: string) {
  try {
    const f = await download(id, name);
    await f.preview();
  } catch (e) {
    Alert.alert('Datei lässt sich nicht öffnen', e instanceof Error ? e.message : String(e));
  }
}

/** Downloads a file from a thread's workspace (box folder) and opens it in Quick Look. */
export async function openWorkspaceFile(threadId: string, path: string) {
  try {
    const name = path.split('/').pop() || 'datei';
    const safe = `${threadId.slice(0, 8)}-${path.replace(/[^\w.\- ]+/g, '_')}`;
    const target = new File(Paths.cache, safe || name);
    if (target.exists) target.delete();
    const url = apiUrl(`/threads/${threadId}/workspace/file?path=${encodeURIComponent(path)}&download=1`);
    const f = await File.downloadFileAsync(url, target, { headers: authHeaders(), idempotent: true });
    await f.preview();
  } catch (e) {
    Alert.alert('Datei lässt sich nicht öffnen', e instanceof Error ? e.message : String(e));
  }
}
