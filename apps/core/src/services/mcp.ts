import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { mcpServers } from "@bibu/db";
import { db } from "../db";
import { decryptOptional } from "../crypto";
import { log } from "../log";
import { classifyExternal } from "@bibu/shared";
import { defineTool, truncate, type ToolDef } from "../tools/types";
import { McpOAuthProvider, readOAuth, serverIdFromState, stateMatches } from "./mcp-oauth";

type Conn = { client: Client; at: number; key: string; tools: Array<{ name: string; description?: string; inputSchema: Record<string, unknown>; readOnly: boolean }> };
const conns = new Map<string, Conn>();

type ServerRow = typeof mcpServers.$inferSelect;

function connKey(s: ServerRow): string {
  return `${s.url}|${s.transport}|${s.headersEnc ?? ""}|${s.updatedAt.getTime()}`;
}

export const AUTH_NEEDED = "Anmeldung beim Anbieter nötig";

export class McpAuthRequired extends Error {
  constructor(readonly authUrl: string | null) {
    super(AUTH_NEEDED);
  }
}

function transportFor(s: ServerRow, provider: McpOAuthProvider): StreamableHTTPClientTransport | SSEClientTransport {
  const headers = JSON.parse(decryptOptional(s.headersEnc) ?? "{}") as Record<string, string>;
  const url = new URL(s.url);
  return s.transport === "sse"
    ? new SSEClientTransport(url, { requestInit: { headers }, authProvider: provider })
    : new StreamableHTTPClientTransport(url, { requestInit: { headers }, authProvider: provider });
}

async function connect(s: ServerRow, interactive = false): Promise<Conn> {
  const existing = conns.get(s.id);
  if (existing && existing.key === connKey(s) && Date.now() - existing.at < 10 * 60 * 1000) return existing;
  if (existing) await existing.client.close().catch(() => undefined);
  const provider = new McpOAuthProvider(s.id, s.userId, s.oauthEnc);
  if (!interactive && s.oauthEnc && !provider.hasTokens) throw new McpAuthRequired(null);
  const client = new Client({ name: "bibuwork", version: "0.1.0" });
  try {
    await client.connect(transportFor(s, provider));
  } catch (err) {
    await client.close().catch(() => undefined);
    if (err instanceof UnauthorizedError || provider.authUrl) throw new McpAuthRequired(provider.authUrl?.toString() ?? null);
    throw err;
  }
  const list = await client.listTools();
  const conn: Conn = {
    client,
    at: Date.now(),
    key: connKey(s),
    tools: list.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema as Record<string, unknown>, readOnly: t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint !== true })),
  };
  conns.set(s.id, conn);
  return conn;
}

export type McpTestResult = { ok: boolean; tools: string[]; error: string | null; authUrl: string | null };

export async function testMcpServer(userId: string, serverId: string): Promise<McpTestResult> {
  const [s] = await db.select().from(mcpServers).where(and(eq(mcpServers.id, serverId), eq(mcpServers.userId, userId)));
  if (!s) throw new Error("Server nicht gefunden");
  conns.delete(s.id);
  try {
    const c = await connect(s, true);
    await db.update(mcpServers).set({ lastError: null, toolCount: c.tools.length }).where(eq(mcpServers.id, s.id));
    return { ok: true, tools: c.tools.map((t) => t.name), error: null, authUrl: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.update(mcpServers).set({ lastError: msg }).where(eq(mcpServers.id, s.id));
    return { ok: false, tools: [], error: msg, authUrl: err instanceof McpAuthRequired ? err.authUrl : null };
  }
}

export class McpOAuthError extends Error {}

export async function finishMcpOAuth(userId: string, state: string, code: string): Promise<ServerRow> {
  const serverId = serverIdFromState(state);
  if (!serverId) throw new McpOAuthError("Ungültige Anmeldung");
  const [s] = await db.select().from(mcpServers).where(and(eq(mcpServers.id, serverId), eq(mcpServers.userId, userId)));
  if (!s) throw new McpOAuthError("Ungültige Anmeldung");
  if (!stateMatches(readOAuth(s.oauthEnc).state, state)) throw new McpOAuthError("Die Anmeldung passt nicht zu dieser Sitzung. Bitte erneut anmelden.");
  const provider = new McpOAuthProvider(s.id, userId, s.oauthEnc);
  await transportFor(s, provider).finishAuth(code);
  conns.delete(s.id);
  return s;
}

export async function signOutMcp(userId: string, serverId: string): Promise<void> {
  closeMcp(serverId);
  await db.update(mcpServers).set({ oauthEnc: null, updatedAt: new Date() }).where(and(eq(mcpServers.id, serverId), eq(mcpServers.userId, userId)));
}

export function closeMcp(serverId: string): void {
  const c = conns.get(serverId);
  conns.delete(serverId);
  void c?.client.close().catch(() => undefined);
}

const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);

export async function mcpToolsFor(userId: string): Promise<ToolDef[]> {
  const servers = await db.select().from(mcpServers).where(and(eq(mcpServers.userId, userId), eq(mcpServers.enabled, true)));
  const out: ToolDef[] = [];
  for (const s of servers) {
    let conn: Conn;
    try {
      conn = await connect(s);
      if (s.lastError || s.toolCount !== conn.tools.length) {
        await db.update(mcpServers).set({ lastError: null, toolCount: conn.tools.length }).where(eq(mcpServers.id, s.id));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn({ err: msg, server: s.name }, "MCP Server nicht erreichbar");
      await db.update(mcpServers).set({ lastError: msg }).where(eq(mcpServers.id, s.id));
      continue;
    }
    for (const t of conn.tools) {
      const name = `mcp__${safe(s.name)}__${safe(t.name)}`.slice(0, 64);
      out.push(
        defineTool({
          name,
          category: "mcp",
          description: `[${s.name}] ${t.description ?? t.name}`.slice(0, 1000),
          schema: z.record(z.string(), z.unknown()),
          jsonSchema: { type: "object", ...t.inputSchema },
          label: () => `${s.name} · ${t.name}`,
          classify: () => classifyExternal("mcp", t.name, t.readOnly),
          async execute(input) {
            const c = await connect(s);
            const res = await c.client.callTool({ name: t.name, arguments: input });
            const content = (res.content ?? []) as Array<{ type: string; text?: string; mimeType?: string }>;
            const text = content.map((p) => (p.type === "text" ? (p.text ?? "") : `[${p.type}${p.mimeType ? ` ${p.mimeType}` : ""}]`)).join("\n");
            const structured = res.structuredContent ? `\n${JSON.stringify(res.structuredContent)}` : "";
            return { output: truncate(text + structured || "(leer)", 30_000), isError: Boolean(res.isError), summary: t.name };
          },
        }),
      );
    }
  }
  return out;
}
