import { and, desc, eq, gte, lt, sql as dsql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { auditLog, invitations, session, usage, user, userLimits } from "@bibu/db";
import { getScreenSettings, saveScreenSettings, stopScreenSessionsFor } from "../../services/screen";
import { AdminModelSettingsInput, BudgetInput, CreateInviteInput } from "@bibu/shared";
import { sysDb as db } from "../../db";
import { env } from "../../env";
import { encrypt, randomToken } from "../../crypto";
import { body, notFound, router, bad } from "../context";
import { getModelSettings, instanceAnthropicKey, instanceOpenAI, saveModelSettings } from "../../services/settings";
import { monthStart } from "../../services/budget";

export const adminRoutes = router();

adminRoutes.get("/users", async (c) => {
  const [users, limits, spend] = await Promise.all([
    db.select().from(user).orderBy(user.createdAt),
    db.select().from(userLimits),
    db
      .select({
        userId: usage.userId,
        cost: dsql<number>`sum(${usage.costUsd})`.mapWith(Number),
        tokens: dsql<number>`sum(${usage.inputTokens} + ${usage.outputTokens})`.mapWith(Number),
      })
      .from(usage)
      .where(gte(usage.createdAt, monthStart()))
      .groupBy(usage.userId),
  ]);
  return c.json(
    users.map((u) => {
      const l = limits.find((x) => x.userId === u.id);
      const s = spend.find((x) => x.userId === u.id);
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        disabled: u.disabled,
        createdAt: u.createdAt.toISOString(),
        monthCostUsd: s?.cost ?? 0,
        monthTokens: s?.tokens ?? 0,
        limitCostUsd: l?.monthlyCostUsd ?? null,
        limitTokens: l?.monthlyTokens ?? null,
        screenAllowed: l?.screenAllowed ?? false,
      };
    }),
  );
});

adminRoutes.patch("/users/:id", async (c) => {
  const me = c.get("user");
  const input = await body(c, z.object({ role: z.enum(["admin", "user"]).optional(), disabled: z.boolean().optional() }));
  const id = c.req.param("id");
  if (id === me.id && (input.role === "user" || input.disabled)) bad("Du kannst dich nicht selbst herabstufen oder sperren");
  const [u] = await db.update(user).set({ ...input, updatedAt: new Date() }).where(eq(user.id, id)).returning();
  if (!u) notFound("Nutzer");
  if (input.disabled) await db.delete(session).where(eq(session.userId, id));
  return c.json({ ok: true });
});

adminRoutes.put("/users/:id/screen", async (c) => {
  const me = c.get("user");
  const { allowed } = await body(c, z.object({ allowed: z.boolean() }));
  const id = c.req.param("id");
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.id, id));
  if (!u) notFound("Nutzer");
  await db.insert(userLimits).values({ userId: id, screenAllowed: allowed }).onConflictDoUpdate({ target: userLimits.userId, set: { screenAllowed: allowed, updatedAt: new Date() } });
  if (!allowed) stopScreenSessionsFor(id, "Bildschirm Stufe entzogen");
  await db.insert(auditLog).values({ userId: me.id, tool: "screen_permission", category: "admin", permissionMode: "-", decision: "admin", status: "ok", input: { target: id, allowed } });
  return c.json({ ok: true });
});

adminRoutes.get("/screen", async (c) => c.json(await getScreenSettings()));

adminRoutes.put("/screen", async (c) => {
  const input = await body(c, z.object({ sessionMinutes: z.number().int().min(1).max(240), frameIntervalMs: z.number().int().min(500).max(10_000) }));
  await saveScreenSettings(input);
  return c.json({ ok: true });
});

adminRoutes.delete("/users/:id", async (c) => {
  const id = c.req.param("id");
  if (id === c.get("user").id) bad("Du kannst dich nicht selbst entfernen");
  await db.delete(user).where(eq(user.id, id));
  return c.json({ ok: true });
});

adminRoutes.put("/users/:id/budget", async (c) => {
  const input = await body(c, BudgetInput);
  const id = c.req.param("id");
  await db
    .insert(userLimits)
    .values({ userId: id, monthlyCostUsd: input.monthlyCostUsd, monthlyTokens: input.monthlyTokens })
    .onConflictDoUpdate({ target: userLimits.userId, set: { monthlyCostUsd: input.monthlyCostUsd, monthlyTokens: input.monthlyTokens, updatedAt: new Date() } });
  return c.json({ ok: true });
});

adminRoutes.get("/invites", async (c) => {
  const rows = await db.select().from(invitations).orderBy(desc(invitations.createdAt));
  return c.json(
    rows.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      url: `${env.APP_URL}/register?invite=${i.token}`,
      usedAt: i.usedAt?.toISOString() ?? null,
      expiresAt: i.expiresAt.toISOString(),
      createdAt: i.createdAt.toISOString(),
    })),
  );
});

adminRoutes.post("/invites", async (c) => {
  const input = await body(c, CreateInviteInput);
  const token = randomToken(24);
  const [i] = await db
    .insert(invitations)
    .values({ token, email: input.email?.toLowerCase() ?? null, role: input.role, userId: c.get("user").id, expiresAt: new Date(Date.now() + input.expiresInDays * 86_400_000) })
    .returning();
  if (!i) throw new Error("Einladung konnte nicht angelegt werden");
  return c.json({ id: i.id, url: `${env.APP_URL}/register?invite=${token}`, expiresAt: i.expiresAt.toISOString() }, 201);
});

adminRoutes.delete("/invites/:id", async (c) => {
  await db.delete(invitations).where(eq(invitations.id, c.req.param("id")));
  return c.json({ ok: true });
});

adminRoutes.get("/models", async (c) => {
  const s = await getModelSettings();
  const inst = instanceOpenAI(s);
  return c.json({
    hasAnthropicKey: Boolean(instanceAnthropicKey(s)),
    anthropicFromEnv: !s.anthropicApiKeyEnc && Boolean(env.ANTHROPIC_API_KEY),
    openaiBaseUrl: inst.baseUrl,
    hasOpenaiKey: Boolean(inst.apiKey),
    openaiFromEnv: !s.openaiBaseUrl && Boolean(env.OPENAI_BASE_URL),
    defaultProvider: s.defaultProvider,
    defaultModels: s.defaultModels,
    allowUserKeys: s.allowUserKeys,
    prices: s.prices,
    monitor: s.monitor,
  });
});

adminRoutes.patch("/models", async (c) => {
  const input = await body(c, AdminModelSettingsInput);
  const s = await getModelSettings();
  if (input.anthropicApiKey !== undefined) s.anthropicApiKeyEnc = input.anthropicApiKey ? encrypt(input.anthropicApiKey) : null;
  if (input.openaiBaseUrl !== undefined) s.openaiBaseUrl = input.openaiBaseUrl || null;
  if (input.openaiApiKey !== undefined) s.openaiApiKeyEnc = input.openaiApiKey ? encrypt(input.openaiApiKey) : null;
  if (input.defaultProvider !== undefined) s.defaultProvider = input.defaultProvider;
  if (input.defaultModels) s.defaultModels = { ...s.defaultModels, ...Object.fromEntries(Object.entries(input.defaultModels).filter(([, v]) => v !== undefined)) };
  if (input.allowUserKeys !== undefined) s.allowUserKeys = input.allowUserKeys;
  if (input.prices) s.prices = input.prices;
  if (input.monitor) s.monitor = { ...s.monitor, ...input.monitor };
  await saveModelSettings(s);
  return c.json({ ok: true });
});

adminRoutes.get("/audit", async (c) => {
  const limit = Math.min(Number(c.req.query("limit") ?? 100) || 100, 500);
  const conds: SQL[] = [];
  const userId = c.req.query("userId");
  const tool = c.req.query("tool");
  const before = c.req.query("before");
  if (userId) conds.push(eq(auditLog.userId, userId));
  if (tool) conds.push(eq(auditLog.tool, tool));
  if (before) conds.push(lt(auditLog.createdAt, new Date(before)));
  const rows = await db
    .select({ a: auditLog, name: user.name })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.userId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
  return c.json(
    rows.map(({ a, name }) => ({
      id: a.id,
      userId: a.userId,
      userName: name,
      threadId: a.threadId,
      jobId: a.jobId,
      tool: a.tool,
      category: a.category,
      permissionMode: a.permissionMode,
      decision: a.decision,
      status: a.status,
      durationMs: a.durationMs,
      input: a.input,
      output: a.output,
      createdAt: a.createdAt.toISOString(),
    })),
  );
});

adminRoutes.get("/instance", async (c) => {
  const [users, threadsCount] = await Promise.all([db.$count(user), db.execute(dsql`select count(*)::int as n from threads`)]);
  return c.json({
    appUrl: env.APP_URL,
    version: "0.1.0",
    users,
    threads: (threadsCount as unknown as Array<{ n: number }>)[0]?.n ?? 0,
    firecrawl: env.FIRECRAWL_API_URL,
    browserless: env.BROWSERLESS_URL.replace(/token=[^&]+/, "token=…"),
    dataDir: env.DATA_DIR,
  });
});
