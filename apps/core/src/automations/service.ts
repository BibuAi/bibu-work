import { createHmac, timingSafeEqual } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { CronExpressionParser } from "cron-parser";
import { and, eq, lte } from "drizzle-orm";
import { automations } from "@bibu/db";
import { normalizeRelPath, userRoot, type AutomationTarget, type JobKind } from "@bibu/shared";
import { db, sysDb } from "../db";
import { killState } from "../services/killswitch";
import { expireApprovals } from "../services/approvals";
import { withUser } from "@bibu/db";
import { env } from "../env";
import { log } from "../log";
import { boss, QUEUES } from "../queue";
import { decryptOptional, randomToken } from "../crypto";
import { startThreadTask } from "../agent/jobs";
import { startWorkflow } from "./workflows";
import { checkMailbox } from "./mail";
import { fillParams } from "../agent/workflow-text";

type Row = typeof automations.$inferSelect;

export function nextCron(cron: string, timezone: string, from = new Date()): Date {
  return CronExpressionParser.parse(cron, { currentDate: from, tz: timezone }).next().toDate();
}

export function validateCron(cron: string, timezone: string): string | null {
  try {
    nextCron(cron, timezone);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export function computeNextRun(kind: Row["kind"], config: Record<string, unknown>, from = new Date()): Date | null {
  if (kind === "cron") return nextCron(String(config.cron), String(config.timezone ?? "Europe/Berlin"), from);
  if (kind === "wake") return new Date(String(config.at));
  if (kind === "watch_mail" || kind === "watch_folder") return new Date(from.getTime() + Number(config.intervalMinutes ?? 5) * 60_000);
  return null;
}

export function newWebhookToken(): string {
  return randomToken(24);
}

export async function createWakeup(opts: { userId: string; threadId: string; at: Date; note: string; createdBy: "user" | "agent" }) {
  const [row] = await db
    .insert(automations)
    .values({
      userId: opts.userId,
      kind: "wake",
      name: opts.note.slice(0, 80) || "Wake up",
      config: { at: opts.at.toISOString(), threadId: opts.threadId, note: opts.note },
      target: null,
      createdBy: opts.createdBy,
      nextRunAt: opts.at,
    })
    .returning();
  return row;
}

function payloadText(payload: Record<string, unknown>): string {
  const s = JSON.stringify(payload, null, 2);
  return s.length > 20_000 ? `${s.slice(0, 20_000)}\n…` : s;
}

const kindMap: Record<Row["kind"], JobKind> = { cron: "cron", webhook: "webhook", wake: "wake", watch_mail: "watch", watch_folder: "watch" };
const triggerLabel: Record<Row["kind"], string> = {
  cron: "Zeitplan",
  webhook: "Webhook",
  wake: "Wake up",
  watch_mail: "Neue Mail",
  watch_folder: "Dateiänderung",
};

export async function fireTarget(a: Row, target: AutomationTarget, payload: Record<string, unknown>): Promise<void> {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload)) flat[k] = typeof v === "string" ? v : JSON.stringify(v);
  const notice = `Ausgelöst durch ${triggerLabel[a.kind]} „${a.name}“`;
  if (target.type === "workflow") {
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(target.params)) params[k] = fillParams(v, flat);
    if (Object.keys(payload).length) params.payload = payloadText(payload);
    await startWorkflow({ userId: a.userId, workflowId: target.workflowId, params, trigger: a.kind, kind: kindMap[a.kind], notice });
    return;
  }
  const quietNote = target.quiet
    ? "\n\n(Stiller Lauf: Melde dich nur mit send_message, wenn es etwas Neues oder Wichtiges gibt. Sonst beende deinen Zug ohne Nachricht, dann bleibt der Chat ruhig.)"
    : "";
  const prompt = `${fillParams(target.prompt, flat)}${Object.keys(payload).length && !target.prompt.includes("{{") ? `\n\nDaten des Auslösers:\n${payloadText(payload)}` : ""}${quietNote}`;
  await startThreadTask({
    userId: a.userId,
    title: a.name,
    prompt,
    projectId: target.projectId,
    permissionMode: target.permissionMode,
    threadId: target.threadId,
    kind: kindMap[a.kind],
    noticeText: notice,
    quiet: target.quiet,
  });
}

async function scanFolder(a: Row): Promise<Array<{ path: string; size: number; mtime: string; change: "neu" | "geändert" }>> {
  const cfg = a.config as { path: string; pattern?: string };
  const base = path.resolve(env.DATA_DIR, userRoot(a.userId));
  const dir = path.resolve(base, normalizeRelPath(cfg.path));
  if (!dir.startsWith(base)) throw new Error("Ordner liegt außerhalb deiner Dateien");
  const seen = (a.state.files ?? {}) as Record<string, number>;
  const now: Record<string, number> = {};
  const changes: Array<{ path: string; size: number; mtime: string; change: "neu" | "geändert" }> = [];
  const first = !a.state.files;
  async function walk(d: string, depth: number) {
    let names: string[];
    try {
      names = await readdir(d);
    } catch {
      return;
    }
    for (const n of names) {
      if (n.startsWith(".")) continue;
      const full = path.join(d, n);
      const st = await stat(full).catch(() => null);
      if (!st) continue;
      if (st.isDirectory()) {
        if (depth < 6) await walk(full, depth + 1);
        continue;
      }
      const rel = path.relative(base, full).split(path.sep).join("/");
      if (cfg.pattern && !rel.toLowerCase().includes(cfg.pattern.toLowerCase().replace(/\*/g, ""))) continue;
      now[rel] = st.mtimeMs;
      if (!first && seen[rel] === undefined) changes.push({ path: rel, size: st.size, mtime: st.mtime.toISOString(), change: "neu" });
      else if (!first && seen[rel] !== st.mtimeMs) changes.push({ path: rel, size: st.size, mtime: st.mtime.toISOString(), change: "geändert" });
    }
  }
  await walk(dir, 0);
  await db.update(automations).set({ state: { ...a.state, files: now } }).where(eq(automations.id, a.id));
  return changes;
}

export async function runAutomation(automationId: string, payload: Record<string, unknown> | null): Promise<void> {
  const [owner] = await sysDb.select({ userId: automations.userId }).from(automations).where(eq(automations.id, automationId));
  if (!owner) return;
  await withUser(owner.userId, () => runAutomationAsOwner(automationId, payload));
}

async function runAutomationAsOwner(automationId: string, payload: Record<string, unknown> | null): Promise<void> {
  const [a] = await db.select().from(automations).where(eq(automations.id, automationId));
  if (!a || !a.enabled) return;
  const now = new Date();
  const kill = await killState(a.userId);
  if (kill.active) {
    await db.update(automations).set({ lastError: kill.reason, lastRunAt: now }).where(eq(automations.id, a.id));
    return;
  }
  try {
    if (a.kind === "wake") {
      const cfg = a.config as { threadId: string; note: string };
      await startThreadTask({
        userId: a.userId,
        title: a.name,
        prompt: `Wake up: ${cfg.note || "Zeit, weiterzumachen."}`,
        projectId: null,
        permissionMode: "text",
        threadId: cfg.threadId,
        kind: "wake",
        noticeText: "Wake up",
      });
      await db.update(automations).set({ enabled: false, lastRunAt: now, nextRunAt: null, runCount: a.runCount + 1, lastError: null }).where(eq(automations.id, a.id));
      return;
    }
    if (!a.target) throw new Error("Kein Ziel konfiguriert");
    if (a.kind === "watch_mail") {
      const password = decryptOptional(a.secretEnc) ?? "";
      const { mails, state } = await checkMailbox(a.config as never, password, a.state);
      await db.update(automations).set({ state }).where(eq(automations.id, a.id));
      for (const m of mails) await fireTarget(a, a.target, m);
    } else if (a.kind === "watch_folder") {
      const changes = await scanFolder(a);
      if (changes.length) await fireTarget(a, a.target, { dateien: changes, anzahl: changes.length });
    } else {
      await fireTarget(a, a.target, payload ?? {});
    }
    await db
      .update(automations)
      .set({ lastRunAt: now, runCount: a.runCount + 1, lastError: null })
      .where(eq(automations.id, a.id));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn({ err: msg, automation: a.id }, "Automatisierung fehlgeschlagen");
    await db
      .update(automations)
      .set({ lastError: msg, lastRunAt: now, ...(a.kind === "wake" ? { enabled: false, nextRunAt: null } : {}) })
      .where(eq(automations.id, a.id));
  }
}

export async function tick(): Promise<void> {
  await expireApprovals().catch((err) => log.warn({ err }, "Ablauf von Freigaben fehlgeschlagen"));
  const due = await sysDb
    .select({ id: automations.id, kind: automations.kind, config: automations.config, nextRunAt: automations.nextRunAt })
    .from(automations)
    .where(and(eq(automations.enabled, true), lte(automations.nextRunAt, new Date())));
  for (const a of due) {
    const following = a.kind === "wake" ? null : computeNextRun(a.kind, a.config, new Date());
    await sysDb.update(automations).set({ nextRunAt: following }).where(eq(automations.id, a.id));
    await boss.send(QUEUES.automationRun, { automationId: a.id, payload: null }, { singletonKey: `${a.id}:${a.nextRunAt?.getTime() ?? 0}` });
  }
}

/** A call to a webhook: checked (signature, duplicate delivery), then run. */
export async function triggerWebhook(
  token: string,
  payload: Record<string, unknown>,
  meta: { raw: string; signature: string | null; delivery: string | null } = { raw: "", signature: null, delivery: null },
): Promise<"ok" | "missing" | "unsigned" | "duplicate"> {
  const [a] = await sysDb.select().from(automations).where(and(eq(automations.webhookToken, token), eq(automations.kind, "webhook")));
  if (!a || !a.enabled) return "missing";
  const secret = decryptOptional(a.secretEnc);
  if ((a.config as { requireSignature?: boolean }).requireSignature) {
    if (!secret || !meta.signature) return "unsigned";
    const want = `sha256=${createHmac("sha256", secret).update(meta.raw).digest("hex")}`;
    const got = meta.signature.startsWith("sha256=") ? meta.signature : `sha256=${meta.signature}`;
    if (want.length !== got.length || !timingSafeEqual(Buffer.from(want), Buffer.from(got))) return "unsigned";
  }
  if (meta.delivery) {
    // The same delivery (a retry of the sender) runs only once.
    const seen = ((a.state as { deliveries?: string[] }).deliveries ?? []).slice(-200);
    if (seen.includes(meta.delivery)) return "duplicate";
    await sysDb.update(automations).set({ state: { ...a.state, deliveries: [...seen, meta.delivery] } }).where(eq(automations.id, a.id));
  }
  await boss.send(QUEUES.automationRun, { automationId: a.id, payload });
  return "ok";
}
