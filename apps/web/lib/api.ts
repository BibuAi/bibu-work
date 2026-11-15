export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const msg = (data as { error?: string; message?: string } | null)?.error ?? (data as { message?: string } | null)?.message ?? `Fehler ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set("content-type", "application/json");
  const res = await fetch(`/api${path}`, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body, credentials: "same-origin" });
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth") && !location.pathname.startsWith("/login") && !location.pathname.startsWith("/register")) {
    location.href = "/login";
  }
  return parse<T>(res);
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, json?: unknown) => api<T>(path, { method: "POST", json: json ?? {} });
export const put = <T>(path: string, json?: unknown) => api<T>(path, { method: "PUT", json: json ?? {} });
export const patch = <T>(path: string, json?: unknown) => api<T>(path, { method: "PATCH", json: json ?? {} });
export const del = <T>(path: string) => api<T>(path, { method: "DELETE" });

export async function upload<T>(path: string, files: File[], extra: Record<string, string> = {}): Promise<T> {
  const form = new FormData();
  for (const f of files) form.append("file", f, f.name);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return api<T>(path, { method: "POST", body: form });
}

export function subscribe<E>(path: string, onEvent: (e: E) => void, onReady?: () => void): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let retry = 1000;
  const open = () => {
    if (closed) return;
    es = new EventSource(`/api${path}`, { withCredentials: true });
    es.addEventListener("ready", () => {
      retry = 1000;
      onReady?.();
    });
    es.addEventListener("message", (m) => {
      try {
        onEvent(JSON.parse((m as MessageEvent<string>).data) as E);
      } catch {
        return;
      }
    });
    es.onerror = () => {
      es?.close();
      if (closed) return;
      setTimeout(open, retry);
      retry = Math.min(retry * 2, 15_000);
    };
  };
  open();
  return () => {
    closed = true;
    es?.close();
  };
}
