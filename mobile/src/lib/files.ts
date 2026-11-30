import { File, Paths } from 'expo-file-system';
import { Alert } from 'react-native';

import { authHeaders, fileUrl } from './api';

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
