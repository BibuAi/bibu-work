import { openViewer } from './viewer';

// Files open in the full screen viewer (app/viewer.tsx), like an artifact in Claude.

/** Opens a BibuWork file in the viewer. */
export function openFile(id: string, name: string) {
  openViewer({ kind: 'file', id, name });
}

/** Opens a file from a thread's workspace (box folder) in the viewer. */
export function openWorkspaceFile(threadId: string, path: string) {
  openViewer({ kind: 'workspace', threadId, path });
}

/** Opens a view built with render_html in the viewer. */
export function openHtml(title: string, html: string) {
  openViewer({ kind: 'html', title, html });
}
