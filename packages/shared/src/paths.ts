export function userRoot(userId: string): string {
  return `users/${userId}`;
}

export function projectWorkspace(userId: string, projectId: string): string {
  return `users/${userId}/projects/${projectId}`;
}

export function threadWorkspace(userId: string, threadId: string): string {
  return `users/${userId}/threads/${threadId}`;
}

export function pluginsRoot(userId: string): string {
  return `users/${userId}/plugins`;
}

export function workspaceFor(userId: string, thread: { id: string; projectId: string | null }): string {
  return thread.projectId ? projectWorkspace(userId, thread.projectId) : threadWorkspace(userId, thread.id);
}

export function normalizeRelPath(p: string): string {
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) throw new Error(`Pfad verlässt den Arbeitsbereich: ${p}`);
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  return parts.join("/");
}

export function stripWorkspacePrefix(p: string): string {
  const s = p.replace(/\\/g, "/");
  if (s === "/workspace") return "";
  if (s.startsWith("/workspace/")) return s.slice("/workspace/".length);
  return s.replace(/^\/+/, "");
}
