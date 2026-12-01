import { and, asc, desc, eq, gte, ilike, inArray, isNull, or, sql as dsql } from "drizzle-orm";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { env } from "../../env";
import { deleteVault, listVault, saveVault, vaultDTO } from "../../services/vault";
import { createToken, deleteToken, listTokens, tokenDTO } from "../../services/tokens";
import { auditLog, chatgptTokens, jobCheckpoints, jobs, memories, notifications, projects, pushSubscriptions, threads, usage, userSettings } from "@bibu/db";
import { MemoryInput, PushSubscriptionInput, UserSettingsInput, type UserEvent, VaultInput, ApiTokenInput } from "@bibu/shared";
import { db } from "../../db";
import { bus } from "../../bus";
import { encrypt } from "../../crypto";
import { body, notFound, router, bad } from "../context";
import { getModelSettings, getUserSettings, ensureUserSettings, instanceAnthropicKey, instanceOpenAI } from "../../services/settings";
import { budgetState, monthStart } from "../../services/budget";
import { cancelDeviceFlow, chatgptStatus, disconnectChatgpt, startDeviceFlow } from "../../models/chatgpt/auth";
import { availableProviders, defaultModelFor, effectiveProvider, listChatgptModels, modelsFor } from "../../models/registry";
import { emailAvailable, notify, vapidPublicKey } from "../../services/notify";
import { checkpointDTO, jobDTO, notificationDTO, threadDTO } from "../../services/dto";
import { runnerHub } from "../../runner/hub";
import { killState } from "../../services/killswitch";
import { screenAllowed } from "../../services/screen";

export const userRoutes = router();

userRoutes.get("/me", async (c) => {
  const u = c.get("user");
  const [settings, budget, chatgpt, ep, ms, kill] = await Promise.all([getUserSettings(u.id), budgetState(u.id), chatgptStatus(u.id), effectiveProvider(u.id), getModelSettings(), killState(u.id)]);
  return c.json({
    user: u,
    provider: ep.provider,
    providerProblem: ep.reason,
    chatgpt: { connected: chatgpt.connected, email: chatgpt.email, plan: chatgpt.plan },
    budget,
    killSwitch: kill,
    settings: {
      provider: settings.provider,
      model: settings.model,
      hasAnthropicKey: Boolean(settings.anthropicApiKey),
      openaiBaseUrl: settings.openaiBaseUrl,
      hasOpenaiKey: Boolean(settings.openaiApiKey),
      memoryEnabled: settings.memoryEnabled,
      defaultPermissionMode: settings.defaultPermissionMode,
      screenAllowed: await screenAllowed(u.id),
      notifications: settings.notifications,
    },
    instance: {
      hasAnthropic: Boolean(instanceAnthropicKey(ms)),
      hasOpenai: Boolean(instanceOpenAI(ms).baseUrl),
      allowUserKeys: ms.allowUserKeys,
      defaultModels: ms.defaultModels,
      emailAvailable: emailAvailable(),
      runners: runnerHub.list().length,
    },
  });
});

userRoutes.patch("/settings", async (c) => {
  const u = c.get("user");
  const input = await body(c, UserSettingsInput);
  await ensureUserSettings(u.id);
  const patch: Partial<typeof userSettings.$inferInsert> = { updatedAt: new Date() };
  if (input.provider !== undefined) patch.provider = input.provider;
  if (input.model !== undefined) patch.model = input.model || null;
  if (input.anthropicApiKey !== undefined) patch.anthropicApiKeyEnc = input.anthropicApiKey ? encrypt(input.anthropicApiKey) : null;
  if (input.openaiBaseUrl !== undefined) patch.openaiBaseUrl = input.openaiBaseUrl || null;
  if (input.openaiApiKey !== undefined) patch.openaiApiKeyEnc = input.openaiApiKey ? encrypt(input.openaiApiKey) : null;
  if (input.memoryEnabled !== undefined) patch.memoryEnabled = input.memoryEnabled;
  if (input.defaultPermissionMode !== undefined) patch.defaultPermissionMode = input.defaultPermissionMode;
  if (input.notifications !== undefined) patch.notifications = input.notifications;
  await db.update(userSettings).set(patch).where(eq(userSettings.userId, u.id));
  return c.json({ ok: true });
});

userRoutes.get("/models", async (c) => {
  const u = c.get("user");
  const provider = (c.req.query("provider") ?? (await effectiveProvider(u.id)).provider) as string | null;
  const ms = await getModelSettings();
  if (provider === "chatgpt") {
    try {
      return c.json({ provider, models: await listChatgptModels(u.id), error: null });
    } catch (err) {
      return c.json({ provider, models: ms.defaultModels.chatgpt ? [{ id: ms.defaultModels.chatgpt, name: ms.defaultModels.chatgpt }] : [], error: err instanceof Error ? err.message : String(err) });
    }
  }
  if (provider === "anthropic") {
    const ids = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"];
    return c.json({ provider, models: ids.map((id) => ({ id, name: id })), error: null });
  }
  if (provider === "openai") {
    const us = await getUserSettings(u.id);
    const inst = instanceOpenAI(ms);
    const own = ms.allowUserKeys && us.openaiBaseUrl;
    const base = (own ? us.openaiBaseUrl : inst.baseUrl) ?? "";
    const key = own ? us.openaiApiKey : inst.apiKey;
    try {
      const res = await fetch(`${base.replace(/\/+$/, "")}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = (await res.json()) as { data?: Array<{ id: string }> };
      return c.json({ provider, models: (j.data ?? []).map((m) => ({ id: m.id, name: m.id })), error: null });
    } catch (err) {
      return c.json({ provider, models: [{ id: ms.defaultModels.openai, name: ms.defaultModels.openai }], error: err instanceof Error ? err.message : String(err) });
    }
  }
  return c.json({ provider, models: [], error: "Kein Anbieter eingerichtet" });
});

userRoutes.get("/model-options", async (c) => {
  const u = c.get("user");
  const labels: Record<string, string> = { chatgpt: "ChatGPT Konto", anthropic: "Anthropic", openai: "OpenAI kompatibel" };
  const providers = await availableProviders(u.id);
  const eff = await effectiveProvider(u.id);
  const out = await Promise.all(
    providers.map(async (p) => {
      const [models, def] = await Promise.all([modelsFor(u.id, p).catch(() => []), defaultModelFor(u.id, p).catch(() => null)]);
      return { id: p, label: labels[p], defaultModel: def, models };
    }),
  );
  return c.json({ defaultProvider: eff.provider, providers: out });
});

userRoutes.get("/chatgpt", async (c) => c.json(await chatgptStatus(c.get("user").id)));
userRoutes.post("/chatgpt/device", async (c) => {
  try {
    return c.json(await startDeviceFlow(c.get("user").id));
  } catch (err) {
    bad(err instanceof Error ? err.message : String(err));
  }
});
userRoutes.delete("/chatgpt/device", async (c) => {
  cancelDeviceFlow(c.get("user").id);
  return c.json({ ok: true });
});
userRoutes.delete("/chatgpt", async (c) => {
  await disconnectChatgpt(c.get("user").id);
  return c.json({ ok: true });
});

userRoutes.get("/tokens", async (c) => c.json((await listTokens(c.get("user").id)).map(tokenDTO)));
userRoutes.post("/tokens", async (c) => {
  const input = await body(c, ApiTokenInput);
  const { row, token } = await createToken(c.get("user").id, input.name, input.scope);
  return c.json({ ...tokenDTO(row), token, url: input.scope === "ical" ? `${env.APP_URL}/api/hooks/ical/${token}.ics` : null }, 201);
});
userRoutes.delete("/tokens/:id", async (c) => {
  await deleteToken(c.get("user").id, c.req.param("id"));
  return c.json({ ok: true });
});

userRoutes.get("/vault", async (c) => c.json((await listVault(c.get("user").id)).map(vaultDTO)));
userRoutes.post("/vault", async (c) => {
  const input = await body(c, VaultInput);
  return c.json(vaultDTO(await saveVault(c.get("user").id, input)), 201);
});
userRoutes.delete("/vault/:id", async (c) => {
  await deleteVault(c.get("user").id, c.req.param("id"));
  return c.json({ ok: true });
});

userRoutes.get("/memories", async (c) => {
  const rows = await db.select().from(memories).where(eq(memories.userId, c.get("user").id)).orderBy(desc(memories.createdAt));
  return c.json(rows.map((m) => ({ id: m.id, text: m.text, projectId: m.projectId, source: m.source, kind: m.kind, createdAt: m.createdAt.toISOString() })));
});
userRoutes.post("/memories", async (c) => {
  const u = c.get("user");
  const input = await body(c, MemoryInput);
  if (input.projectId) {
    const [p] = await db.select().from(projects).where(and(eq(projects.id, input.projectId), eq(projects.userId, u.id)));
    if (!p) notFound("Projekt");
  }
  const [m] = await db.insert(memories).values({ userId: u.id, text: input.text, projectId: input.projectId, kind: input.kind, source: "user" }).returning();
  return c.json(m, 201);
});
userRoutes.patch("/memories/:id", async (c) => {
  const u = c.get("user");
  const input = await body(c, MemoryInput);
  const [m] = await db
    .update(memories)
    .set({ text: input.text, projectId: input.projectId, kind: input.kind, updatedAt: new Date() })
    .where(and(eq(memories.id, c.req.param("id")), eq(memories.userId, u.id)))
    .returning();
  if (!m) notFound("Eintrag");
  return c.json(m);
});
userRoutes.delete("/memories/:id", async (c) => {
  await db.delete(memories).where(and(eq(memories.id, c.req.param("id")), eq(memories.userId, c.get("user").id)));
  return c.json({ ok: true });
});
userRoutes.delete("/memories", async (c) => {
  await db.delete(memories).where(eq(memories.userId, c.get("user").id));
  return c.json({ ok: true });
});

userRoutes.get("/usage", async (c) => {
  const u = c.get("user");
  const days = Math.min(Math.max(Number(c.req.query("days") ?? 30) || 30, 1), 365);
  const since = new Date(Date.now() - days * 86_400_000);
  since.setHours(0, 0, 0, 0);
  const day = dsql<string>`to_char(${usage.createdAt} at time zone 'Europe/Berlin', 'YYYY-MM-DD')`;
  const [daily, byModel, byProject, totals, month, jobCount] = await Promise.all([
    db
      .select({ day, tokens: dsql<number>`sum(${usage.inputTokens} + ${usage.outputTokens})`.mapWith(Number), cost: dsql<number>`sum(${usage.costUsd})`.mapWith(Number) })
      .from(usage)
      .where(and(eq(usage.userId, u.id), gte(usage.createdAt, since)))
      .groupBy(day)
      .orderBy(day),
    db
      .select({ model: usage.model, provider: usage.provider, tokens: dsql<number>`sum(${usage.inputTokens} + ${usage.outputTokens})`.mapWith(Number), cost: dsql<number>`sum(${usage.costUsd})`.mapWith(Number) })
      .from(usage)
      .where(and(eq(usage.userId, u.id), gte(usage.createdAt, since)))
      .groupBy(usage.model, usage.provider),
    db
      .select({ projectId: usage.projectId, name: projects.name, tokens: dsql<number>`sum(${usage.inputTokens} + ${usage.outputTokens})`.mapWith(Number), cost: dsql<number>`sum(${usage.costUsd})`.mapWith(Number) })
      .from(usage)
      .leftJoin(projects, eq(projects.id, usage.projectId))
      .where(and(eq(usage.userId, u.id), gte(usage.createdAt, since)))
      .groupBy(usage.projectId, projects.name),
    db
      .select({
        input: dsql<number>`coalesce(sum(${usage.inputTokens}), 0)`.mapWith(Number),
        output: dsql<number>`coalesce(sum(${usage.outputTokens}), 0)`.mapWith(Number),
        cost: dsql<number>`coalesce(sum(${usage.costUsd}), 0)`.mapWith(Number),
        chatgptCost: dsql<number>`coalesce(sum(case when ${usage.provider} = 'chatgpt' then ${usage.costUsd} else 0 end), 0)`.mapWith(Number),
      })
      .from(usage)
      .where(and(eq(usage.userId, u.id), gte(usage.createdAt, since))),
    budgetState(u.id),
    db.select({ n: dsql<number>`count(*)`.mapWith(Number) }).from(jobs).where(and(eq(jobs.userId, u.id), eq(jobs.status, "done"), gte(jobs.createdAt, since))),
  ]);
  return c.json({ days, daily, byModel, byProject, totals: totals[0], month, monthStart: monthStart().toISOString(), jobsDone: jobCount[0]?.n ?? 0 });
});

userRoutes.get("/monitor", async (c) => {
  const u = c.get("user");
  const active = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.userId, u.id), inArray(jobs.status, ["queued", "running", "paused", "waiting"])))
    .orderBy(desc(jobs.createdAt));
  const recent = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.userId, u.id), inArray(jobs.status, ["done", "failed", "cancelled"])))
    .orderBy(desc(jobs.createdAt))
    .limit(25);
  const ids = [...active, ...recent].map((j) => j.threadId);
  const titles = ids.length ? await db.select({ id: threads.id, title: threads.title }).from(threads).where(inArray(threads.id, ids)) : [];
  const titleMap = Object.fromEntries(titles.map((t) => [t.id, t.title]));
  return c.json({
    active: active.map((j) => ({ ...jobDTO(j), threadTitle: titleMap[j.threadId] ?? "" })),
    recent: recent.map((j) => ({ ...jobDTO(j), threadTitle: titleMap[j.threadId] ?? "" })),
    runners: runnerHub.list().map((r) => ({ id: r.info.id, name: r.info.name, labels: r.info.labels, capabilities: r.info.capabilities })),
  });
});

userRoutes.get("/monitor/jobs/:id", async (c) => {
  const u = c.get("user");
  const [j] = await db.select().from(jobs).where(and(eq(jobs.id, c.req.param("id")), eq(jobs.userId, u.id)));
  if (!j) notFound("Job");
  const [cps, log, t] = await Promise.all([
    db.select().from(jobCheckpoints).where(eq(jobCheckpoints.jobId, j.id)).orderBy(asc(jobCheckpoints.step)),
    db.select().from(auditLog).where(and(eq(auditLog.jobId, j.id), eq(auditLog.userId, u.id))).orderBy(desc(auditLog.createdAt)).limit(200),
    db.select().from(threads).where(eq(threads.id, j.threadId)),
  ]);
  return c.json({
    job: jobDTO(j),
    thread: t[0] ? threadDTO(t[0]) : null,
    checkpoints: cps.map(checkpointDTO),
    log: log.map((l) => ({ id: l.id, tool: l.tool, status: l.status, decision: l.decision, durationMs: l.durationMs, output: l.output, input: l.input, createdAt: l.createdAt.toISOString() })),
  });
});

userRoutes.get("/notifications", async (c) => {
  const rows = await db.select().from(notifications).where(eq(notifications.userId, c.get("user").id)).orderBy(desc(notifications.createdAt)).limit(50);
  return c.json(rows.map(notificationDTO));
});
userRoutes.post("/notifications/read", async (c) => {
  await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, c.get("user").id), isNull(notifications.readAt)));
  return c.json({ ok: true });
});
// Check off a single notification (used by the iPhone app).
userRoutes.post("/notifications/:id/read", async (c) => {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, c.req.param("id")), eq(notifications.userId, c.get("user").id), isNull(notifications.readAt)));
  return c.json({ ok: true });
});
userRoutes.post("/notifications/test", async (c) => {
  await notify({ userId: c.get("user").id, kind: "update", title: "Test von BibuWork", body: "Benachrichtigungen funktionieren.", force: true });
  return c.json({ ok: true });
});

userRoutes.get("/push/key", (c) => c.json({ publicKey: vapidPublicKey() }));
userRoutes.post("/push/subscribe", async (c) => {
  const u = c.get("user");
  const input = await body(c, PushSubscriptionInput);
  await db
    .insert(pushSubscriptions)
    .values({ userId: u.id, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: u.id, p256dh: input.keys.p256dh, auth: input.keys.auth } });
  return c.json({ ok: true });
});
userRoutes.post("/push/unsubscribe", async (c) => {
  const { endpoint } = await body(c, z.object({ endpoint: z.string() }));
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, c.get("user").id)));
  return c.json({ ok: true });
});

userRoutes.get("/search", async (c) => {
  const u = c.get("user");
  const q = (c.req.query("q") ?? "").trim();
  if (!q) return c.json({ threads: [], projects: [] });
  const like = `%${q.replace(/[%_]/g, "\\$&")}%`;
  const [ts, ps] = await Promise.all([
    db
      .select()
      .from(threads)
      .where(and(eq(threads.userId, u.id), or(ilike(threads.title, like), dsql`exists (select 1 from messages m where m.thread_id = ${threads.id} and m.parts::text ilike ${like})`)))
      .orderBy(desc(threads.lastActivityAt))
      .limit(15),
    db.select().from(projects).where(and(eq(projects.userId, u.id), ilike(projects.name, like))).limit(8),
  ]);
  return c.json({ threads: ts.map(threadDTO), projects: ps.map((p) => ({ id: p.id, name: p.name })) });
});

userRoutes.get("/events", async (c) => {
  const u = c.get("user");
  return streamSSE(c, async (stream) => {
    const queue: UserEvent[] = [];
    let wake: (() => void) | null = null;
    const off = bus.onUser(u.id, (e) => {
      queue.push(e);
      wake?.();
    });
    stream.onAbort(() => {
      off();
      wake?.();
    });
    await stream.writeSSE({ event: "ready", data: "{}" });
    while (!stream.aborted) {
      if (!queue.length) {
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, 15_000);
        });
        wake = null;
      }
      if (!queue.length) await stream.writeSSE({ event: "ping", data: "{}" });
      while (queue.length) {
        const e = queue.shift();
        if (e) await stream.writeSSE({ event: "message", data: JSON.stringify(e) });
      }
    }
    off();
  });
});

userRoutes.get("/chatgpt-connected", async (c) => {
  const [row] = await db.select({ source: chatgptTokens.source }).from(chatgptTokens).where(eq(chatgptTokens.userId, c.get("user").id));
  return c.json({ connected: row?.source === "device" });
});
