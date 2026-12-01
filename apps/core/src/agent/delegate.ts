import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { jobs, messages, threads, type workflowRuns, type workflows } from "@bibu/db";
import { workspaceFor, type ToolCallPart, type WorkflowStep } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { threadDTO } from "../services/dto";
import { ensureBotBox, runnerForThread } from "../services/workspace";
import { ensurePrimaryBot } from "../services/bots";
import { executeTool } from "../tools/execute";
import { shellTool } from "../tools/builtin/shell";
import type { ToolDef } from "../tools/types";
import { addMessage, setThreadStatus } from "./threads";
import { cancelJob, createJob } from "./jobs";
import { fillParams } from "./workflow-text";

export const SUMMARY_LIMIT = 4000;

export class DelegatedStepError extends Error {}

export function isDelegated(step: WorkflowStep): boolean {
  return step.runnerLabels.length > 0 || step.script.trim().length > 0;
}

export function shellQuote(value: string): string {
  return `'${value.split("'").join(`'"'"'`)}'`;
}

export function scriptWithParams(script: string, params: Record<string, string>): string {
  const lines = Object.entries(params)
    .filter(([k]) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k))
    .map(([k, v]) => `export BIBU_PARAM_${k.toUpperCase()}=${shellQuote(v)}`);
  return [...lines, script].join("\n");
}

export function stdoutOf(output: string): string {
  const m = /(?:^|\n\n)stdout:\n([\s\S]*?)(?:\n\nstderr:\n[\s\S]*)?$/.exec(output);
  return (m?.[1] ?? "").trim();
}

type Wf = typeof workflows.$inferSelect;
type Run = typeof workflowRuns.$inferSelect;

export type DelegatedResult = { text: string; runnerId: string; runnerName: string; childThreadId: string };

async function createChildThread(opts: { userId: string; parentThreadId: string; wf: Wf; step: WorkflowStep }) {
  const [child] = await db
    .insert(threads)
    .values({
      userId: opts.userId,
      projectId: opts.step.projectId,
      botIds: opts.step.projectId ? [opts.step.projectId] : [],
      title: `${opts.wf.name} · ${opts.step.title}`,
      permissionMode: opts.step.script.trim() ? "full" : opts.wf.permissionMode,
      runnerLabels: opts.step.runnerLabels,
      parentThreadId: opts.parentThreadId,
    })
    .returning();
  if (!child) throw new DelegatedStepError("Unter Thread konnte nicht angelegt werden");
  bus.user(opts.userId, { type: "thread.updated", thread: threadDTO(child) });
  return child;
}

async function runScript(opts: { userId: string; child: typeof threads.$inferSelect; parentJobId: string; script: string; signal: AbortSignal }): Promise<string> {
  const { userId, child } = opts;
  const toolCallId = `script_${randomUUID()}`;
  const input = { command: opts.script, timeoutSec: 900 };
  await addMessage({ userId, threadId: child.id, jobId: null, role: "user", kind: "workflow-step", parts: [{ type: "text", text: "Skript Schritt aus dem Workflow" }] });
  const part: ToolCallPart = { type: "tool-call", toolCallId, toolName: "shell", input, status: "running" };
  const msg = await addMessage({ userId, threadId: child.id, jobId: null, role: "assistant", kind: "chat", parts: [part] });
  await setThreadStatus(userId, child.id, "running");
  const started = Date.now();
  const tools = new Map<string, ToolDef>([["shell", shellTool as ToolDef]]);
  const result = await executeTool(
    {
      userId,
      threadId: child.id,
      jobId: opts.parentJobId,
      projectId: child.projectId,
      botId: child.projectId,
      boxKey: child.projectId ?? (await ensurePrimaryBot(userId)).id,
      mode: "full",
      workspace: workspaceFor(userId, child),
      toolCallId,
      signal: opts.signal,
      emit: (e) => bus.thread(child.id, e),
      runner: () => runnerForThread(child.id, userId),
      box: async () => ensureBotBox(userId, child.projectId ?? (await ensurePrimaryBot(userId)).id),
    },
    { toolCallId, toolName: "shell", input },
    tools,
  );
  const done: ToolCallPart = { ...part, status: result.isError || result.awaiting ? "error" : "done", output: result.output, summary: result.summary, isError: result.isError, durationMs: Date.now() - started };
  await db.update(messages).set({ parts: [done] }).where(eq(messages.id, msg.id));
  bus.thread(child.id, { type: "message.updated", message: { ...msg, parts: [done] } as never });
  await setThreadStatus(userId, child.id, "idle");
  if (result.awaiting) throw new DelegatedStepError("Das Skript braucht eine Freigabe. Skript Schritte müssen ohne Rückfrage laufen.");
  if (result.isError) throw new DelegatedStepError(`Skript fehlgeschlagen: ${result.output.slice(0, 500)}`);
  return stdoutOf(result.output);
}

async function waitForChild(userId: string, jobId: string, signal: AbortSignal): Promise<typeof jobs.$inferSelect> {
  while (true) {
    if (signal.aborted) {
      await cancelJob(userId, jobId).catch(() => undefined);
      throw new DelegatedStepError("Abgebrochen");
    }
    const [j] = await db.select().from(jobs).where(eq(jobs.id, jobId));
    if (!j) throw new DelegatedStepError("Unter Job verschwunden");
    if (j.status === "done" || j.status === "failed" || j.status === "cancelled") return j;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function runAgent(opts: { userId: string; child: typeof threads.$inferSelect; wf: Wf; step: WorkflowStep; params: Record<string, string>; signal: AbortSignal }): Promise<string> {
  const { userId, child } = opts;
  const text = `${opts.step.title}\n\n${fillParams(opts.step.instruction, opts.params)}\n\nDu bearbeitest einen einzelnen Schritt des Workflows „${opts.wf.name}“. Antworte am Ende mit einer kurzen Zusammenfassung des Ergebnisses ohne weiteren Werkzeugaufruf.`;
  await addMessage({ userId, threadId: child.id, jobId: null, role: "user", kind: "workflow-step", parts: [{ type: "text", text }] });
  const job = await createJob({ userId, threadId: child.id, kind: "workflow", title: child.title });
  const finished = await waitForChild(userId, job.id, opts.signal);
  if (finished.status !== "done") throw new DelegatedStepError(`Unter Thread endete mit ${finished.status}${finished.error ? `: ${finished.error}` : ""}`);
  const [last] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.threadId, child.id), eq(messages.role, "assistant"), eq(messages.kind, "chat")))
    .orderBy(desc(messages.createdAt))
    .limit(1);
  return (last?.parts ?? [])
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("\n")
    .trim();
}

export async function runDelegatedStep(opts: { userId: string; parentThreadId: string; parentJobId: string; wf: Wf; run: Run; index: number; signal: AbortSignal }): Promise<DelegatedResult> {
  const step = opts.wf.steps[opts.index];
  if (!step) throw new DelegatedStepError("Schritt fehlt");
  const child = await createChildThread({ userId: opts.userId, parentThreadId: opts.parentThreadId, wf: opts.wf, step });
  const runner = await runnerForThread(child.id, opts.userId);
  const text = step.script.trim()
    ? await runScript({ userId: opts.userId, child, parentJobId: opts.parentJobId, script: scriptWithParams(step.script, opts.run.params), signal: opts.signal })
    : await runAgent({ userId: opts.userId, child, wf: opts.wf, step, params: opts.run.params, signal: opts.signal });
  return { text: (text || "(kein Ergebnis)").slice(0, SUMMARY_LIMIT), runnerId: runner.info.id, runnerName: runner.info.name, childThreadId: child.id };
}
