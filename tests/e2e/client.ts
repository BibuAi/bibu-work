import { execFileSync } from "node:child_process";

export const BASE = process.env.E2E_BASE_URL ?? "";

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export class Client {
  private cookies = new Map<string, string>();

  async raw(path: string, init: { method?: string; json?: unknown } = {}): Promise<{ status: number; data: unknown }> {
    const headers: Record<string, string> = { origin: BASE };
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (init.json !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${BASE}/api${path}`, { method: init.method ?? (init.json !== undefined ? "POST" : "GET"), headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const idx = pair?.indexOf("=") ?? -1;
      if (pair && idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
    const text = await res.text();
    return { status: res.status, data: parseBody(text) };
  }

  async stream(path: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const headers: Record<string, string> = { origin: BASE, accept: "text/event-stream" };
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(`${BASE}/api${path}`, { headers, signal });
    if (!res.ok || !res.body) throw new Error(`Stream ${path} -> ${res.status}`);
    return res.body;
  }

  async call<T>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
    const r = await this.raw(path, init);
    if (r.status >= 400) throw new Error(`${init.method ?? "GET"} ${path} -> ${r.status} ${JSON.stringify(r.data)}`);
    return r.data as T;
  }
}

export async function waitFor<T>(what: string, fn: () => Promise<T | null | undefined | false>, timeoutMs = 60_000, everyMs = 250): Promise<T> {
  const until = Date.now() + timeoutMs;
  let last: unknown = null;
  while (Date.now() < until) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      last = err;
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
  throw new Error(`Zeitüberschreitung: ${what}${last ? ` (${String(last)})` : ""}`);
}

export function docker(...args: string[]): { code: number; out: string } {
  try {
    return { code: 0, out: execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim() };
  } catch (err) {
    const e = err as { status?: number; stdout?: string };
    return { code: e.status ?? 1, out: (e.stdout ?? "").trim() };
  }
}

export function boxContainer(threadId: string): string | null {
  const r = docker("ps", "-q", "--filter", `label=bibu.thread=${threadId}`, "--filter", "status=running");
  return r.out.split("\n").filter(Boolean)[0] ?? null;
}

export type ToolPart = { type: "tool-call"; toolCallId: string; toolName: string; status: string; output?: string; approvalId?: string };
export type ThreadData = {
  thread: { id: string; status: string; permissionMode: string };
  job: { id: string; status: string } | null;
  messages: Array<{ role: string; parts: Array<{ type: string } & Partial<ToolPart>> }>;
  approvals: Array<{ id: string; status: string; tool: string; title: string }>;
};

export function toolParts(d: ThreadData): ToolPart[] {
  return d.messages.flatMap((m) => m.parts.filter((p): p is ToolPart => p.type === "tool-call"));
}

export async function adminClient(): Promise<Client> {
  const c = new Client();
  await waitFor("Web erreichbar", async () => (await fetch(`${BASE}/api/health`).catch(() => null))?.ok, 120_000, 1000);
  const reg = await c.raw("/register", { json: { name: "E2E Admin", email: "admin@e2e.test", password: "e2e-passwort-123" } });
  if (reg.status >= 400) await c.call("/auth/sign-in/email", { json: { email: "admin@e2e.test", password: "e2e-passwort-123" } });
  for (const k of await c.call<Array<{ id: string }>>("/admin/kill-switches")) await c.call(`/admin/kill-switches/${k.id}`, { method: "DELETE" });
  return c;
}
