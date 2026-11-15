import { randomUUID } from "node:crypto";
import os from "node:os";
import { env } from "../../env";
import { forceChatgptRefresh, getChatgptAccess, type ChatGptAccess } from "./auth";

export interface ChatGptTransport {
  readonly name: string;
  readonly baseUrl: string;
  postResponses(body: unknown, signal?: AbortSignal): Promise<Response>;
  listModels(): Promise<Array<{ id: string; name: string }>>;
}

function codexHeaders(access: ChatGptAccess, sessionId: string): Record<string, string> {
  const version = env.CHATGPT_CLIENT_VERSION;
  const h: Record<string, string> = {
    authorization: `Bearer ${access.accessToken}`,
    originator: "codex_cli_rs",
    version,
    "user-agent": `codex_cli_rs/${version} (${os.type()} ${os.release()}; ${os.arch()}) bibuwork`,
    "session-id": sessionId,
    "thread-id": sessionId,
    "openai-beta": "responses=experimental",
    accept: "text/event-stream",
    "content-type": "application/json",
  };
  if (access.accountId) h["chatgpt-account-id"] = access.accountId;
  return h;
}

export class CodexBackendTransport implements ChatGptTransport {
  readonly name = "codex-backend";
  readonly baseUrl = env.CHATGPT_BASE_URL.replace(/\/+$/, "");
  private readonly sessionId: string;

  constructor(private readonly userId: string, sessionId?: string) {
    this.sessionId = sessionId ?? randomUUID();
  }

  private async withAuth(fn: (access: ChatGptAccess) => Promise<Response>): Promise<Response> {
    const first = await fn(await getChatgptAccess(this.userId));
    if (first.status !== 401) return first;
    await first.body?.cancel();
    return fn(await forceChatgptRefresh(this.userId));
  }

  postResponses(body: unknown, signal?: AbortSignal): Promise<Response> {
    return this.withAuth((access) =>
      fetch(`${this.baseUrl}/responses`, {
        method: "POST",
        headers: codexHeaders(access, this.sessionId),
        body: JSON.stringify(body),
        signal,
      }),
    );
  }

  async listModels(): Promise<Array<{ id: string; name: string }>> {
    const res = await this.withAuth((access) =>
      fetch(`${this.baseUrl}/models?client_version=${encodeURIComponent(env.CHATGPT_CLIENT_VERSION)}`, {
        headers: { ...codexHeaders(access, this.sessionId), accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      }),
    );
    if (!res.ok) throw new Error(`Modellliste nicht abrufbar (${res.status})`);
    const j = (await res.json()) as { models?: Array<{ slug?: string; display_name?: string; visibility?: string; priority?: number }> };
    return (j.models ?? [])
      .filter((m) => m.slug && (m.visibility === undefined || m.visibility === "list"))
      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
      .map((m) => ({ id: m.slug as string, name: m.display_name ?? (m.slug as string) }));
  }
}
