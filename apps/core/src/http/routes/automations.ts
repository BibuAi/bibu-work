import { and, desc, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { withUser } from "../../db";
import { userForToken } from "../../services/tokens";
import { routinesCalendar } from "../../automations/ical";
import { automations, projects, threads, workflowRuns, workflows } from "@bibu/db";
import { AutomationInput, RunWorkflowInput, WorkflowInput, type AutomationTarget } from "@bibu/shared";
import { db } from "../../db";
import { env } from "../../env";
import { boss, QUEUES } from "../../queue";
import { decrypt, encrypt } from "../../crypto";
import { body, notFound, router, bad } from "../context";
import { computeNextRun, newWebhookToken, triggerWebhook, validateCron } from "../../automations/service";
import { startWorkflow, WorkflowParamError } from "../../automations/workflows";
import { testMailbox } from "../../automations/mail";
import { BudgetBlockedError } from "../../agent/jobs";

export const workflowRoutes = router();
export const automationRoutes = router();
export const hookRoutes = router();

function wfDTO(w: typeof workflows.$inferSelect, runs?: { count: number; last: string | null }) {
  return {
    id: w.id,
    name: w.name,
    description: w.description,
    projectId: w.projectId,
    permissionMode: w.permissionMode,
    params: w.params,
    steps: w.steps,
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
    runCount: runs?.count ?? 0,
    lastRunAt: runs?.last ?? null,
  };
}

async function checkProject(userId: string, projectId: string | null) {
  if (!projectId) return;
  const [p] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.userId, userId)));
  if (!p) notFound("Projekt");
}

workflowRoutes.get("/", async (c) => {
  const u = c.get("user");
  const [list, runs] = await Promise.all([
    db.select().from(workflows).where(eq(workflows.userId, u.id)).orderBy(desc(workflows.updatedAt)),
    db.select().from(workflowRuns).where(eq(workflowRuns.userId, u.id)).orderBy(desc(workflowRuns.createdAt)),
  ]);
  return c.json(
    list.map((w) => {
      const mine = runs.filter((r) => r.workflowId === w.id);
      return wfDTO(w, { count: mine.length, last: mine[0]?.createdAt.toISOString() ?? null });
    }),
  );
});

workflowRoutes.get("/:id", async (c) => {
  const u = c.get("user");
  const [w] = await db.select().from(workflows).where(and(eq(workflows.id, c.req.param("id")), eq(workflows.userId, u.id)));
  if (!w) notFound("Workflow");
  const runs = await db.select().from(workflowRuns).where(and(eq(workflowRuns.workflowId, w.id), eq(workflowRuns.userId, u.id))).orderBy(desc(workflowRuns.createdAt)).limit(30);
  return c.json({
    workflow: wfDTO(w, { count: runs.length, last: runs[0]?.createdAt.toISOString() ?? null }),
    runs: runs.map((r) => ({ id: r.id, threadId: r.threadId, jobId: r.jobId, status: r.status, currentStep: r.currentStep, params: r.params, trigger: r.trigger, createdAt: r.createdAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null })),
  });
});

workflowRoutes.post("/", async (c) => {
  const u = c.get("user");
  const input = await body(c, WorkflowInput);
  await checkProject(u.id, input.projectId);
  const [w] = await db.insert(workflows).values({ userId: u.id, ...input }).returning();
  if (!w) throw new Error("Workflow konnte nicht angelegt werden");
  return c.json(wfDTO(w), 201);
});

workflowRoutes.put("/:id", async (c) => {
  const u = c.get("user");
  const input = await body(c, WorkflowInput);
  await checkProject(u.id, input.projectId);
  const [w] = await db
    .update(workflows)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(workflows.id, c.req.param("id")), eq(workflows.userId, u.id)))
    .returning();
  if (!w) notFound("Workflow");
  return c.json(wfDTO(w));
});

workflowRoutes.delete("/:id", async (c) => {
  const u = c.get("user");
  await db.delete(workflows).where(and(eq(workflows.id, c.req.param("id")), eq(workflows.userId, u.id)));
  return c.json({ ok: true });
});

workflowRoutes.post("/:id/run", async (c) => {
  const u = c.get("user");
  const input = await body(c, RunWorkflowInput);
  try {
    return c.json(await startWorkflow({ userId: u.id, workflowId: c.req.param("id"), params: input.params, trigger: "manual" }));
  } catch (err) {
    if (err instanceof WorkflowParamError) bad(err.message);
    if (err instanceof BudgetBlockedError) throw new HTTPException(402, { message: err.message });
    throw err;
  }
});

type AutomationRow = typeof automations.$inferSelect;

function autoDTO(a: AutomationRow) {
  const config = { ...a.config };
  delete config.password;
  return {
    id: a.id,
    kind: a.kind,
    name: a.name,
    enabled: a.enabled,
    config,
    hasSecret: Boolean(a.secretEnc),
    target: a.target,
    createdBy: a.createdBy,
    webhookUrl: a.webhookToken ? `${env.APP_URL}/api/hooks/${a.webhookToken}` : null,
    webhookSecret: a.kind === "webhook" && a.secretEnc ? decrypt(a.secretEnc) : null,
    nextRunAt: a.nextRunAt?.toISOString() ?? null,
    lastRunAt: a.lastRunAt?.toISOString() ?? null,
    lastError: a.lastError,
    runCount: a.runCount,
    createdAt: a.createdAt.toISOString(),
  };
}

async function validateTarget(userId: string, target: AutomationTarget | undefined) {
  if (!target) return;
  if (target.type === "workflow") {
    const [w] = await db.select().from(workflows).where(and(eq(workflows.id, target.workflowId), eq(workflows.userId, userId)));
    if (!w) notFound("Workflow");
  } else {
    await checkProject(userId, target.projectId);
    if (target.threadId) {
      const [t] = await db.select().from(threads).where(and(eq(threads.id, target.threadId), eq(threads.userId, userId)));
      if (!t) notFound("Thread");
    }
  }
}

async function prepare(userId: string, input: AutomationInput, existing: AutomationRow | null) {
  await validateTarget(userId, input.target);
  if (input.kind === "cron") {
    const err = validateCron(input.config.cron, input.config.timezone);
    if (err) bad(`Ungültiger Zeitplan: ${err}`);
  }
  if (input.kind === "wake") {
    const [t] = await db.select().from(threads).where(and(eq(threads.id, input.config.threadId), eq(threads.userId, userId)));
    if (!t) notFound("Thread");
  }
  let secretEnc = existing?.secretEnc ?? null;
  const config: Record<string, unknown> = { ...input.config };
  if (input.kind === "watch_mail") {
    if (input.config.password) secretEnc = encrypt(input.config.password);
    delete config.password;
    if (!secretEnc) bad("Passwort für das Postfach fehlt");
  }
  const webhookToken = input.kind === "webhook" ? (existing?.webhookToken ?? newWebhookToken()) : null;
  // Every webhook gets a secret to sign its calls with.
  if (input.kind === "webhook" && !secretEnc) secretEnc = encrypt(newWebhookToken());
  const kindChanged = existing && existing.kind !== input.kind;
  return {
    kind: input.kind,
    name: input.name,
    enabled: input.enabled,
    config,
    secretEnc,
    webhookToken,
    target: input.target ?? null,
    nextRunAt: input.enabled ? computeNextRun(input.kind, config, new Date()) : null,
    state: kindChanged ? {} : (existing?.state ?? {}),
  };
}

automationRoutes.get("/wakeups", async (c) => {
  const rows = await db
    .select()
    .from(automations)
    .where(and(eq(automations.userId, c.get("user").id), eq(automations.kind, "wake"), eq(automations.enabled, true)));
  return c.json(
    rows
      .map((a) => ({ id: a.id, threadId: String(a.config.threadId ?? ""), at: String(a.config.at ?? ""), note: String(a.config.note ?? ""), createdBy: a.createdBy }))
      .filter((w) => w.threadId && w.at)
      .sort((x, y) => x.at.localeCompare(y.at)),
  );
});

automationRoutes.get("/", async (c) => {
  const rows = await db.select().from(automations).where(eq(automations.userId, c.get("user").id)).orderBy(desc(automations.createdAt));
  return c.json(rows.map(autoDTO));
});

automationRoutes.post("/", async (c) => {
  const u = c.get("user");
  const input = await body(c, AutomationInput);
  const values = await prepare(u.id, input, null);
  const [a] = await db.insert(automations).values({ userId: u.id, ...values }).returning();
  if (!a) throw new Error("Automatisierung konnte nicht angelegt werden");
  return c.json(autoDTO(a), 201);
});

automationRoutes.put("/:id", async (c) => {
  const u = c.get("user");
  const [existing] = await db.select().from(automations).where(and(eq(automations.id, c.req.param("id")), eq(automations.userId, u.id)));
  if (!existing) notFound("Automatisierung");
  const input = await body(c, AutomationInput);
  const values = await prepare(u.id, input, existing);
  const [a] = await db.update(automations).set({ ...values, updatedAt: new Date() }).where(eq(automations.id, existing.id)).returning();
  return c.json(autoDTO(a ?? existing));
});

automationRoutes.post("/:id/toggle", async (c) => {
  const u = c.get("user");
  const [existing] = await db.select().from(automations).where(and(eq(automations.id, c.req.param("id")), eq(automations.userId, u.id)));
  if (!existing) notFound("Automatisierung");
  const enabled = !existing.enabled;
  const nextRunAt = enabled ? computeNextRun(existing.kind, existing.config, new Date()) : null;
  if (enabled && existing.kind === "wake" && nextRunAt && nextRunAt.getTime() < Date.now()) bad("Der Zeitpunkt liegt in der Vergangenheit");
  const [a] = await db.update(automations).set({ enabled, nextRunAt, updatedAt: new Date() }).where(eq(automations.id, existing.id)).returning();
  return c.json(autoDTO(a ?? existing));
});

automationRoutes.post("/:id/run", async (c) => {
  const u = c.get("user");
  const [existing] = await db.select().from(automations).where(and(eq(automations.id, c.req.param("id")), eq(automations.userId, u.id)));
  if (!existing) notFound("Automatisierung");
  if (!existing.enabled) bad("Die Automatisierung ist pausiert");
  await boss.send(QUEUES.automationRun, { automationId: existing.id, payload: existing.kind === "webhook" ? { test: true } : null });
  return c.json({ ok: true });
});

automationRoutes.delete("/:id", async (c) => {
  const u = c.get("user");
  await db.delete(automations).where(and(eq(automations.id, c.req.param("id")), eq(automations.userId, u.id)));
  return c.json({ ok: true });
});

automationRoutes.post("/test-mail", async (c) => {
  const input = await body(c, AutomationInput);
  if (input.kind !== "watch_mail") bad("Nur für Mail Beobachter");
  let password = input.config.password ?? "";
  const id = c.req.query("id");
  if (!password && id) {
    const [existing] = await db.select().from(automations).where(and(eq(automations.id, id), eq(automations.userId, c.get("user").id)));
    if (existing?.secretEnc) password = (await import("../../crypto")).decrypt(existing.secretEnc);
  }
  return c.json(await testMailbox(input.config, password));
});

/** The routines as a calendar to subscribe to (iCal), read with a calendar token. */
hookRoutes.get("/ical/:file", async (c) => {
  const token = c.req.param("file").replace(/\.ics$/, "");
  const u = await userForToken(token, "ical");
  if (!u) notFound("Kalender");
  const ics = await withUser(u.id, () => routinesCalendar(u.id));
  return c.body(ics, 200, { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store" });
});

hookRoutes.post("/:token", async (c) => {
  // The raw body: a signed webhook is checked against exactly these bytes.
  const raw = await c.req.text();
  let payload: Record<string, unknown> = {};
  const ct = c.req.header("content-type") ?? "";
  try {
    if (ct.includes("application/json")) payload = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    else if (ct.includes("form")) payload = Object.fromEntries(new URLSearchParams(raw).entries()) as Record<string, unknown>;
    else if (raw) payload = { body: raw.slice(0, 50_000) };
  } catch {
    payload = { body: raw.slice(0, 50_000) };
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) payload = { body: payload };
  const signature = c.req.header("x-bibu-signature") ?? c.req.header("x-hub-signature-256") ?? null;
  const delivery = c.req.header("x-bibu-delivery") ?? c.req.header("x-github-delivery") ?? c.req.header("idempotency-key") ?? null;
  const res = await triggerWebhook(c.req.param("token"), payload, { raw, signature, delivery });
  if (res === "missing") notFound("Webhook");
  if (res === "unsigned") throw new HTTPException(401, { message: "Signatur fehlt oder stimmt nicht" });
  if (res === "duplicate") return c.json({ ok: true, duplicate: true }, 200);
  return c.json({ ok: true }, 202);
});
