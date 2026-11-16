import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { approvals, auditLog, jobs, killSwitches, threads, user, workflowRuns } from "@bibu/db";
import { sysDb } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import { runnerHub } from "../runner/hub";
import { closeBrowserSession } from "./browser";
import { stopScreenSessionsFor } from "./screen";
import { jobDTO, threadDTO } from "./dto";

export class KillSwitchError extends Error {}

export type KillState = { active: boolean; reason: string | null; scope: "global" | "user" | null; id: string | null };

let abortJob: (jobId: string) => void = () => undefined;

export function setKillAbort(fn: (jobId: string) => void): void {
  abortJob = fn;
}

export async function killState(userId: string | null): Promise<KillState> {
  const rows = await sysDb
    .select()
    .from(killSwitches)
    .where(and(eq(killSwitches.active, true), userId ? or(eq(killSwitches.scope, "global"), eq(killSwitches.targetUserId, userId)) : eq(killSwitches.scope, "global")));
  const g = rows.find((r) => r.scope === "global") ?? rows[0];
  if (!g) return { active: false, reason: null, scope: null, id: null };
  const label = g.scope === "global" ? "Globaler Kill Switch aktiv" : "Kill Switch für dieses Konto aktiv";
  return { active: true, reason: g.reason ? `${label}: ${g.reason}` : label, scope: g.scope, id: g.id };
}

export async function assertNotKilled(userId: string): Promise<void> {
  const s = await killState(userId);
  if (s.active) throw new KillSwitchError(s.reason ?? "Kill Switch aktiv");
}

async function stopEverything(targetUserId: string | null): Promise<{ jobs: number; boxes: number }> {
  const affected = await sysDb
    .select()
    .from(jobs)
    .where(and(inArray(jobs.status, ["queued", "running", "paused", "waiting"]), targetUserId ? eq(jobs.userId, targetUserId) : undefined));
  for (const j of affected) abortJob(j.id);
  if (affected.length) {
    const ids = affected.map((j) => j.id);
    const updated = await sysDb.update(jobs).set({ status: "cancelled", finishedAt: new Date(), error: "Durch Kill Switch gestoppt" }).where(inArray(jobs.id, ids)).returning();
    for (const j of updated) {
      bus.thread(j.threadId, { type: "job.updated", job: jobDTO(j) });
      bus.user(j.userId, { type: "job.updated", job: jobDTO(j) });
    }
    await sysDb.update(workflowRuns).set({ status: "cancelled", finishedAt: new Date() }).where(inArray(workflowRuns.jobId, ids));
  }
  const pending = await sysDb
    .update(approvals)
    .set({ status: "expired", decidedAt: new Date() })
    .where(and(eq(approvals.status, "pending"), targetUserId ? eq(approvals.userId, targetUserId) : undefined))
    .returning();
  for (const a of pending) bus.thread(a.threadId, { type: "files.changed" });
  const busyThreads = await sysDb
    .update(threads)
    .set({ status: "idle" })
    .where(and(inArray(threads.status, ["running", "paused", "waiting"]), targetUserId ? eq(threads.userId, targetUserId) : undefined))
    .returning();
  for (const t of busyThreads) {
    bus.thread(t.id, { type: "thread.updated", thread: threadDTO(t) });
    bus.user(t.userId, { type: "thread.updated", thread: threadDTO(t) });
  }
  let boxes = 0;
  for (const r of runnerHub.list()) {
    const list = await r.listBoxes().catch(() => []);
    for (const b of list) {
      if (targetUserId && b.userId !== targetUserId) continue;
      await r.stopBox(b.threadId).catch((err) => log.warn({ err }, "Box Stop beim Kill Switch fehlgeschlagen"));
      await closeBrowserSession(b.threadId);
      boxes++;
    }
  }
  const owned = targetUserId ? await sysDb.select({ id: threads.id }).from(threads).where(eq(threads.userId, targetUserId)) : await sysDb.select({ id: threads.id }).from(threads);
  for (const t of owned) await closeBrowserSession(t.id);
  stopScreenSessionsFor(targetUserId, "Kill Switch");
  return { jobs: affected.length, boxes };
}

export async function activateKillSwitch(opts: { scope: "global" | "user"; targetUserId: string | null; reason: string; by: { id: string; role: "admin" | "user" } }) {
  const [row] = await sysDb
    .insert(killSwitches)
    .values({ scope: opts.scope, targetUserId: opts.scope === "user" ? opts.targetUserId : null, reason: opts.reason, createdBy: opts.by.id, createdByRole: opts.by.role })
    .returning();
  const result = await stopEverything(opts.scope === "global" ? null : opts.targetUserId);
  await sysDb.insert(auditLog).values({
    userId: opts.by.id,
    tool: "kill_switch",
    category: "system",
    permissionMode: "-",
    decision: "activate",
    status: "ok",
    input: { scope: opts.scope, targetUserId: opts.targetUserId, reason: opts.reason },
    output: `${result.jobs} Jobs und ${result.boxes} Boxen gestoppt`,
  });
  const notifyUsers = opts.scope === "global" ? (await sysDb.select({ id: user.id }).from(user)).map((u) => u.id) : opts.targetUserId ? [opts.targetUserId] : [];
  const state = await killState(null);
  for (const uid of notifyUsers) bus.user(uid, { type: "killswitch", active: true, reason: opts.scope === "global" ? state.reason : (await killState(uid)).reason });
  log.warn({ scope: opts.scope, target: opts.targetUserId, ...result }, "Kill Switch aktiviert");
  return { killSwitch: row, ...result };
}

export async function releaseKillSwitch(id: string, by: { id: string; role: "admin" | "user" }): Promise<boolean> {
  const [row] = await sysDb.select().from(killSwitches).where(and(eq(killSwitches.id, id), eq(killSwitches.active, true)));
  if (!row) return false;
  if (by.role !== "admin" && (row.scope !== "user" || row.targetUserId !== by.id || row.createdByRole !== "user")) return false;
  await sysDb.update(killSwitches).set({ active: false, releasedAt: new Date(), releasedBy: by.id }).where(eq(killSwitches.id, id));
  await sysDb.insert(auditLog).values({ userId: by.id, tool: "kill_switch", category: "system", permissionMode: "-", decision: "release", status: "ok", input: { id, scope: row.scope, targetUserId: row.targetUserId } });
  const targets = row.scope === "global" ? (await sysDb.select({ id: user.id }).from(user)).map((u) => u.id) : row.targetUserId ? [row.targetUserId] : [];
  for (const uid of targets) {
    const s = await killState(uid);
    bus.user(uid, { type: "killswitch", active: s.active, reason: s.reason });
  }
  return true;
}

export async function listKillSwitches() {
  return sysDb.select().from(killSwitches).where(eq(killSwitches.active, true));
}

export async function ownKillSwitch(userId: string) {
  const [row] = await sysDb.select().from(killSwitches).where(and(eq(killSwitches.active, true), eq(killSwitches.scope, "user"), eq(killSwitches.targetUserId, userId), isNull(killSwitches.releasedAt)));
  return row ?? null;
}
