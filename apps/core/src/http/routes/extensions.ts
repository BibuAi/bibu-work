import { and, desc, eq } from "drizzle-orm";
import { auditLog, mcpServers, plugins, userSettings } from "@bibu/db";
import { HTTPException } from "hono/http-exception";
import { policyRules, resolveKey, type PolicyMap } from "@bibu/shared";
import { getAdminPolicy } from "../../services/policy";
import { assertNotKilled } from "../../services/killswitch";
import { McpServerInput } from "@bibu/shared";
import { z } from "zod";
import { db } from "../../db";
import { encrypt } from "../../crypto";
import { body, notFound, router, bad } from "../context";
import { closeMcp, testMcpServer } from "../../services/mcp";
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
    lastError: s.lastError,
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
  await assertNotKilled(u.id);
  const [us] = await db.select({ toolPolicy: userSettings.toolPolicy }).from(userSettings).where(eq(userSettings.userId, u.id));
  const admin = await getAdminPolicy();
  const verdict = resolveKey("plugin.install", { admin: admin.policy, user: (us?.toolPolicy ?? {}) as PolicyMap, thread: {}, approvedInThread: [] }, policyRules["plugin.install"].default);
  if (verdict === "deny") throw new HTTPException(403, { message: "Plugins installieren ist durch die Richtlinie verboten" });
  if (verdict === "ask" && form.get("confirm") !== "1") throw new HTTPException(428, { message: "Bitte die Installation ausdrücklich bestätigen" });
  await db.insert(auditLog).values({ userId: u.id, tool: "plugin_install", category: "policy", permissionMode: "-", decision: verdict === "ask" ? "confirmed" : "allow", status: "ok", input: { file: file.name } });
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
