import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { mcpServers } from "@bibu/db";
import { db } from "../db";
import { decryptOptional } from "../crypto";
import { log } from "../log";
import { classifyExternal } from "@bibu/shared";
import { defineTool, truncate, type ToolDef } from "../tools/types";

type Conn = { client: Client; at: number; key: string; tools: Array<{ name: string; description?: string; inputSchema: Record<string, unknown>; readOnly: boolean }> };
const conns = new Map<string, Conn>();

type ServerRow = typeof mcpServers.$inferSelect;

function connKey(s: ServerRow): string {
  return `${s.url}|${s.transport}|${s.headersEnc ?? ""}|${s.updatedAt.getTime()}`;
}

async function connect(s: ServerRow): Promise<Conn> {
  const existing = conns.get(s.id);
  if (existing && existing.key === connKey(s) && Date.now() - existing.at < 10 * 60 * 1000) return existing;
  if (existing) await existing.client.close().catch(() => undefined);
  const headers = JSON.parse(decryptOptional(s.headersEnc) ?? "{}") as Record<string, string>;
  const url = new URL(s.url);
  const transport =
    s.transport === "sse"
      ? new SSEClientTransport(url, { requestInit: { headers } })
      : new StreamableHTTPClientTransport(url, { requestInit: { headers } });
  const client = new Client({ name: "bibuwork", version: "0.1.0" });
  await client.connect(transport);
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

export async function testMcpServer(userId: string, serverId: string): Promise<{ ok: boolean; tools: string[]; error: string | null }> {
  const [s] = await db.select().from(mcpServers).where(and(eq(mcpServers.id, serverId), eq(mcpServers.userId, userId)));
  if (!s) throw new Error("Server nicht gefunden");
  conns.delete(s.id);
  try {
    const c = await connect(s);
    await db.update(mcpServers).set({ lastError: null, toolCount: c.tools.length }).where(eq(mcpServers.id, s.id));
    return { ok: true, tools: c.tools.map((t) => t.name), error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.update(mcpServers).set({ lastError: msg }).where(eq(mcpServers.id, s.id));
    return { ok: false, tools: [], error: msg };
  }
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
