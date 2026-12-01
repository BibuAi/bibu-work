import { and, eq } from "drizzle-orm";
import { threads, workflowRuns, workflows } from "@bibu/db";
import type { JobKind } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { threadDTO } from "../services/dto";
import { createJob } from "../agent/jobs";
import { ensureDefaultBot } from "../services/bots";
import { addNotice } from "../agent/threads";

export class WorkflowParamError extends Error {}

export async function startWorkflow(opts: { userId: string; workflowId: string; params: Record<string, string>; trigger: string; kind?: JobKind; notice?: string }) {
  const [wf] = await db.select().from(workflows).where(and(eq(workflows.id, opts.workflowId), eq(workflows.userId, opts.userId)));
  if (!wf) throw new Error("Workflow nicht gefunden");
  const params: Record<string, string> = {};
  for (const p of wf.params) {
    const v = opts.params[p.key] ?? p.defaultValue;
    if (p.required && !v.trim()) throw new WorkflowParamError(`Parameter „${p.label}“ fehlt`);
    params[p.key] = v;
  }
  for (const [k, v] of Object.entries(opts.params)) if (!(k in params)) params[k] = v;
  const home = wf.projectId ?? (await ensureDefaultBot(opts.userId)).id;
  const [t] = await db
    .insert(threads)
    .values({ userId: opts.userId, projectId: home, botIds: [home], title: wf.name, permissionMode: wf.permissionMode })
    .returning();
  if (!t) throw new Error("Thread konnte nicht angelegt werden");
  bus.user(opts.userId, { type: "thread.updated", thread: threadDTO(t) });
  const [run] = await db
    .insert(workflowRuns)
    .values({ userId: opts.userId, workflowId: wf.id, threadId: t.id, params, trigger: opts.trigger })
    .returning();
  if (!run) throw new Error("Workflow Lauf konnte nicht angelegt werden");
  if (opts.notice) await addNotice(opts.userId, t.id, null, "trigger", opts.notice);
  const job = await createJob({ userId: opts.userId, threadId: t.id, kind: opts.kind ?? "workflow", title: wf.name, workflowRunId: run.id });
  await db.update(workflowRuns).set({ jobId: job.id }).where(eq(workflowRuns.id, run.id));
  return { runId: run.id, threadId: t.id, jobId: job.id };
}
