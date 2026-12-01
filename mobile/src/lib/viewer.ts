import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';

import { apiUrl, authHeaders, fileUrl } from './api';

// What the full screen viewer (app/viewer.tsx) shows. Handed over in memory, because HTML can be
// too large for route params.
export type ViewerItem =
  | { kind: 'file'; id: string; name: string }
  | { kind: 'workspace'; threadId: string; path: string }
  | { kind: 'html'; title: string; html: string };

let current: ViewerItem | null = null;

export function openViewer(item: ViewerItem) {
  current = item;
  router.push('/viewer');
}

export function viewerItem() {
  return current;
}

export function viewerName(item: ViewerItem) {
  return item.kind === 'file' ? item.name : item.kind === 'workspace' ? (item.path.split('/').pop() ?? item.path) : item.title;
}

/** Downloads the item into the cache (HTML views are written there) and returns the local file. */
export async function localFile(item: ViewerItem): Promise<File> {
  if (item.kind === 'html') {
    const f = new File(Paths.cache, `ansicht-${Date.now()}.html`);
    f.write(item.html);
    return f;
  }
  if (item.kind === 'file') {
    const safe = item.name.replace(/[^\w.\- ]+/g, '_') || 'datei';
    const target = new File(Paths.cache, `${item.id}-${safe}`);
    if (target.exists) return target;
    return File.downloadFileAsync(fileUrl(item.id, true), target, { headers: authHeaders(), idempotent: true });
  }
  const target = new File(Paths.cache, `${item.threadId.slice(0, 8)}-${item.path.replace(/[^\w.\- ]+/g, '_')}`);
  if (target.exists) target.delete();
  const url = apiUrl(`/threads/${item.threadId}/workspace/file?path=${encodeURIComponent(item.path)}&download=1`);
  return File.downloadFileAsync(url, target, { headers: authHeaders(), idempotent: true });
}

// "Dazu fragen" in the viewer quotes into the open chat's composer, which registers itself here.
let ask: ((text: string) => void) | null = null;
export function setAskHandler(fn: ((text: string) => void) | null) {
  ask = fn;
}
export function askAbout(text: string) {
  if (!ask) return false;
  ask(text);
  return true;
}
