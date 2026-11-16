import { and, desc, eq } from "drizzle-orm";
import { mcpServers, plugins } from "@bibu/db";
import { assertInstallAllowed } from "../../services/install-policy";
import { McpInstallInput, McpServerInput } from "@bibu/shared";
import { z } from "zod";
import { db } from "../../db";
import { encrypt } from "../../crypto";
import { body, notFound, router, bad } from "../context";
import { AUTH_NEEDED, closeMcp, finishMcpOAuth, McpOAuthError, signOutMcp, testMcpServer } from "../../services/mcp";
import { readOAuth } from "../../services/mcp-oauth";
import { fillRemote, installName, McpRegistryError, registryRemote, searchRegistry } from "../../services/mcp-registry";
import { env } from "../../env";
import { deletePlugin, installPluginZip, scanPlugins } from "../../services/plugins";

export const mcpRoutes = router();
export const pluginRoutes = router();

function mcpDTO(s: typeof mcpServers.$inferSelect) {
  return {
    id: s.id,
    name: s.name,
    transport: s.transport,
    url: s.url,
    enabled: s.enabled,
    hasHeaders: Boolean(s.headersEnc),
    registryName: s.registryName,
    auth: s.lastError === AUTH_NEEDED ? ("needed" as const) : readOAuth(s.oauthEnc).tokens ? ("connected" as const) : null,
    lastError: s.lastError === AUTH_NEEDED ? null : s.lastError,
    toolCount: s.toolCount,
    createdAt: s.createdAt.toISOString(),
  };
}

mcpRoutes.get("/", async (c) => {
  const rows = await db.select().from(mcpServers).where(eq(mcpServers.userId, c.get("user").id)).orderBy(desc(mcpServers.createdAt));
  return c.json(rows.map(mcpDTO));
});

mcpRoutes.post("/", async (c) => {
  const u = c.get("user");
  const input = await body(c, McpServerInput);
  const [exists] = await db.select().from(mcpServers).where(and(eq(mcpServers.userId, u.id), eq(mcpServers.name, input.name)));
  if (exists) bad("Ein Server mit diesem Namen existiert bereits");
  const [s] = await db
    .insert(mcpServers)
    .values({ userId: u.id, name: input.name, transport: input.transport, url: input.url, enabled: input.enabled, headersEnc: Object.keys(input.headers).length ? encrypt(JSON.stringify(input.headers)) : null })
    .returning();
  if (!s) throw new Error("Server konnte nicht angelegt werden");
  const test = await testMcpServer(u.id, s.id);
  const [fresh] = await db.select().from(mcpServers).where(eq(mcpServers.id, s.id));
  return c.json({ server: mcpDTO(fresh ?? s), test }, 201);
});

mcpRoutes.patch("/:id", async (c) => {
  const u = c.get("user");
  const input = await body(c, McpServerInput.partial());
  const patch: Partial<typeof mcpServers.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) patch.name = input.name;
  if (input.url !== undefined) patch.url = input.url;
  if (input.transport !== undefined) patch.transport = input.transport;
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.headers !== undefined) patch.headersEnc = Object.keys(input.headers).length ? encrypt(JSON.stringify(input.headers)) : null;
  const [s] = await db.update(mcpServers).set(patch).where(and(eq(mcpServers.id, c.req.param("id")), eq(mcpServers.userId, u.id))).returning();
  if (!s) notFound("Server");
  closeMcp(s.id);
  return c.json(mcpDTO(s));
});

mcpRoutes.post("/:id/test", async (c) => c.json(await testMcpServer(c.get("user").id, c.req.param("id"))));

mcpRoutes.post("/:id/signout", async (c) => {
  await signOutMcp(c.get("user").id, c.req.param("id"));
  return c.json({ ok: true });
});

async function registryGuard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof McpRegistryError) bad(err.message);
    throw err;
  }
}

mcpRoutes.get("/registry", async (c) => c.json(await registryGuard(() => searchRegistry(c.req.query("q") ?? "", c.req.query("cursor") ?? null))));

mcpRoutes.post("/install", async (c) => {
  const u = c.get("user");
  const input = await body(c, McpInstallInput);
  const { entry, remote, raw } = await registryGuard(() => registryRemote(input.registryName, input.remote));
  const filled = await registryGuard(async () => fillRemote(remote, raw, input.values));
  const taken = new Set((await db.select({ name: mcpServers.name }).from(mcpServers).where(eq(mcpServers.userId, u.id))).map((r) => r.name));
  const name = input.name ?? (await registryGuard(async () => installName(entry, taken)));
  if (taken.has(name)) bad("Ein Server mit diesem Namen existiert bereits");
  const [s] = await db
    .insert(mcpServers)
    .values({ userId: u.id, name, transport: remote.transport, url: filled.url, registryName: entry.name, enabled: true, headersEnc: Object.keys(filled.headers).length ? encrypt(JSON.stringify(filled.headers)) : null })
    .returning();
  if (!s) throw new Error("Server konnte nicht angelegt werden");
  const test = await testMcpServer(u.id, s.id);
  const [fresh] = await db.select().from(mcpServers).where(eq(mcpServers.id, s.id));
  return c.json({ server: mcpDTO(fresh ?? s), test }, 201);
});

mcpRoutes.get("/oauth/callback", async (c) => {
  const back = (status: string, msg: string) => c.redirect(`${env.APP_URL.replace(/\/+$/, "")}/extensions?tab=mcp&oauth=${status}&msg=${encodeURIComponent(msg)}`);
  const error = c.req.query("error");
  if (error) return back("fail", c.req.query("error_description") ?? error);
  const code = c.req.query("code") ?? "";
  const state = c.req.query("state") ?? "";
  if (!code || !state) return back("fail", "Antwort des Anbieters unvollständig");
  try {
    const s = await finishMcpOAuth(c.get("user").id, state, code);
    const test = await testMcpServer(c.get("user").id, s.id);
    return back(test.ok ? "ok" : "fail", test.ok ? `${s.name}: ${test.tools.length} Werkzeuge` : (test.error ?? "Verbindung fehlgeschlagen"));
  } catch (err) {
    if (err instanceof McpOAuthError) return back("fail", err.message);
    return back("fail", err instanceof Error ? err.message : String(err));
  }
});

mcpRoutes.delete("/:id", async (c) => {
  const u = c.get("user");
  closeMcp(c.req.param("id"));
  await db.delete(mcpServers).where(and(eq(mcpServers.id, c.req.param("id")), eq(mcpServers.userId, u.id)));
  return c.json({ ok: true });
});

function pluginDTO(p: typeof plugins.$inferSelect) {
  return {
    id: p.id,
    name: p.name,
    version: p.version,
    description: p.description,
    enabled: p.enabled,
    tools: p.manifest.tools.map((t) => ({ name: t.name, description: t.description })),
    hasInstructions: Boolean(p.manifest.instructions.trim()),
    path: p.path,
    updatedAt: p.updatedAt.toISOString(),
  };
}

pluginRoutes.get("/", async (c) => {
  const rows = await db.select().from(plugins).where(eq(plugins.userId, c.get("user").id)).orderBy(desc(plugins.updatedAt));
  return c.json(rows.map(pluginDTO));
});

pluginRoutes.post("/", async (c) => {
  const u = c.get("user");
  const form = await c.req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") bad("ZIP Datei fehlt");
  await assertInstallAllowed(u.id, "plugin.install", form.get("confirm") === "1", { file: file.name });
  try {
    const p = await installPluginZip(u.id, new Uint8Array(await file.arrayBuffer()));
    if (!p) throw new Error("Plugin konnte nicht installiert werden");
    return c.json(pluginDTO(p), 201);
  } catch (err) {
    bad(err instanceof Error ? err.message : String(err));
  }
});

pluginRoutes.post("/scan", async (c) => c.json(await scanPlugins(c.get("user").id)));

pluginRoutes.patch("/:id", async (c) => {
  const u = c.get("user");
  const { enabled } = await body(c, z.object({ enabled: z.boolean() }));
  const [p] = await db.update(plugins).set({ enabled, updatedAt: new Date() }).where(and(eq(plugins.id, c.req.param("id")), eq(plugins.userId, u.id))).returning();
  if (!p) notFound("Plugin");
  return c.json(pluginDTO(p));
});

pluginRoutes.delete("/:id", async (c) => {
  await deletePlugin(c.get("user").id, c.req.param("id"));
  return c.json({ ok: true });
});
