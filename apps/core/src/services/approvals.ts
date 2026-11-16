import { and, asc, desc, eq, lt } from "drizzle-orm";
import { approvals, auditLog, threads, withUser } from "@bibu/db";
import { policyLabel, type ApprovalDTO, type RuleHit } from "@bibu/shared";
import { db, sysDb } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import { notify } from "./notify";
import { getAdminPolicy } from "./policy";
import type { ToolContext, ToolDef } from "../tools/types";

type Row = typeof approvals.$inferSelect;

export function approvalDTO(a: Row): ApprovalDTO {
  return {
    id: a.id,
    threadId: a.threadId,
    jobId: a.jobId,
    toolCallId: a.toolCallId,
    tool: a.tool,
    rules: a.rules as RuleHit[],
    title: a.title,
    description: a.description,
    input: a.input,
    status: a.status,
    expiresAt: a.expiresAt.toISOString(),
    decidedAt: a.decidedAt?.toISOString() ?? null,
    createdAt: a.createdAt.toISOString(),
  };
}

function describe(tool: ToolDef, input: unknown, hits: RuleHit[]): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const main =
    typeof i.command === "string"
      ? `Befehl in der Box:\n${i.command}`
      : typeof i.mode === "string"
        ? `Neuer Permission Mode: ${i.mode}${typeof i.reason === "string" ? `\nBegründung: ${i.reason}` : ""}`
        : `${tool.name} mit\n${JSON.stringify(input, null, 2).slice(0, 2000)}`;
  const why = hits.length ? `\n\nGrund: ${hits.map((h) => `${policyLabel(h.rule)}${h.detail ? ` (${h.detail})` : ""}`).join("; ")}` : "";
  return `${main}${why}`;
}

export async function createApproval(ctx: ToolContext, tool: ToolDef, input: unknown, hits: RuleHit[], askKeys: string[]) {
  const { approvalTimeoutMinutes } = await getAdminPolicy();
  const title = askKeys.map(policyLabel).join(", ") || `Werkzeug ${tool.name}`;
  const [row] = await db
    .insert(approvals)
    .values({
      userId: ctx.userId,
      threadId: ctx.threadId,
      jobId: ctx.jobId,
      toolCallId: ctx.toolCallId,
      tool: tool.name,
      rules: hits,
      askKeys,
      title,
      description: describe(tool, input, hits),
      input: input as object,
      expiresAt: new Date(Date.now() + approvalTimeoutMinutes * 60_000),
    })
    .returning();
  if (!row) throw new Error("Freigabe konnte nicht angelegt werden");
  const dto = approvalDTO(row);
  bus.thread(ctx.threadId, { type: "approval", approval: dto });
  bus.user(ctx.userId, { type: "approval", approval: dto });
  void notify({ userId: ctx.userId, kind: "approval", title: `Freigabe nötig: ${title}`, body: row.description.slice(0, 300), threadId: ctx.threadId, jobId: ctx.jobId });
  return row;
}

let resumeJob: (userId: string, jobId: string) => Promise<void> = async () => undefined;

export function setApprovalResume(fn: (userId: string, jobId: string) => Promise<void>): void {
  resumeJob = fn;
}

export class ApprovalStateError extends Error {}

async function finish(row: Row, status: "approved" | "denied" | "expired", by: string): Promise<Row> {
  const [updated] = await db
    .update(approvals)
    .set({ status, decidedAt: new Date() })
    .where(and(eq(approvals.id, row.id), eq(approvals.status, "pending")))
    .returning();
  if (!updated) throw new ApprovalStateError("Die Freigabe ist nicht mehr offen");
  await db.insert(auditLog).values({
    userId: row.userId,
    threadId: row.threadId,
    jobId: row.jobId,
    tool: "approval",
    category: "policy",
    permissionMode: "-",
    decision: status,
    input: { approvalId: row.id, tool: row.tool, keys: row.askKeys, by },
    status: "ok",
  });
  const dto = approvalDTO(updated);
  bus.thread(row.threadId, { type: "approval", approval: dto });
  bus.user(row.userId, { type: "approval", approval: dto });
  if (row.jobId) await resumeJob(row.userId, row.jobId);
  return updated;
}

export async function decideApproval(userId: string, approvalId: string, decision: "approve" | "deny" | "always"): Promise<Row> {
  const [row] = await db.select().from(approvals).where(and(eq(approvals.id, approvalId), eq(approvals.userId, userId)));
  if (!row) throw new ApprovalStateError("Freigabe nicht gefunden");
  if (row.status !== "pending") throw new ApprovalStateError("Die Freigabe ist nicht mehr offen");
  if (row.expiresAt.getTime() < Date.now()) return finish(row, "expired", "zeitlimit");
  if (decision === "always") {
    const [t] = await db.select({ approvedRules: threads.approvedRules }).from(threads).where(eq(threads.id, row.threadId));
    const next = [...new Set([...(t?.approvedRules ?? []), ...row.askKeys])];
    await db.update(threads).set({ approvedRules: next }).where(eq(threads.id, row.threadId));
  }
  return finish(row, decision === "deny" ? "denied" : "approved", userId);
}

export async function pendingApprovals(threadId: string) {
  return db.select().from(approvals).where(and(eq(approvals.threadId, threadId), eq(approvals.status, "pending"))).orderBy(asc(approvals.createdAt));
}

export async function expireApprovals(): Promise<number> {
  const due = await sysDb
    .select({ id: approvals.id, userId: approvals.userId })
    .from(approvals)
    .where(and(eq(approvals.status, "pending"), lt(approvals.expiresAt, new Date())));
  for (const d of due) {
    await withUser(d.userId, async () => {
      const [row] = await db.select().from(approvals).where(eq(approvals.id, d.id));
      if (row?.status === "pending") await finish(row, "expired", "zeitlimit").catch((err) => log.warn({ err }, "Freigabe Ablauf fehlgeschlagen"));
    });
  }
  return due.length;
}

export async function approvalForCall(threadId: string, toolCallId: string) {
  const [row] = await db.select().from(approvals).where(and(eq(approvals.threadId, threadId), eq(approvals.toolCallId, toolCallId))).orderBy(desc(approvals.createdAt));
  return row ?? null;
}
