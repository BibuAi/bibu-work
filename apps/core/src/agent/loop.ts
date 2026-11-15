import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { inbox, jobCheckpoints, jobs, user, workflowRuns, workflows } from "@bibu/db";
import type { MessagePart, ProviderId, ToolCallPart } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import { ModelConfigError, resolveModel } from "../models/registry";
import { toolsForThread } from "../tools/registry";
import { executeTool } from "../tools/execute";
import type { ToolContext } from "../tools/types";
import { ensureThreadBox, runnerForThread } from "../services/workspace";
import { budgetState } from "../services/budget";
import { getModelSettings } from "../services/settings";
import { notify } from "../services/notify";
import { checkpointDTO, jobDTO } from "../services/dto";
import { workspaceFor } from "@bibu/shared";
import { buildSystemPrompt } from "./prompt";
import { toModelPrompt } from "./convert";
import { runModelStep } from "./step";
import { recordUsage } from "./usage";
import { addMessage, addNotice, getThread, setThreadStatus, threadHistory, updateMessageParts } from "./threads";
import { workflowStepText } from "./workflow-text";

type Control = "pause" | "cancel";
const controls = new Map<string, Control>();
const aborters = new Map<string, AbortController>();

export function requestControl(jobId: string, c: Control): void {
  controls.set(jobId, c);
  if (c === "cancel") aborters.get(jobId)?.abort();
}

export function isJobActive(jobId: string): boolean {
  return aborters.has(jobId);
}

async function updateJob(jobId: string, patch: Partial<typeof jobs.$inferInsert>) {
  const [j] = await db.update(jobs).set(patch).where(eq(jobs.id, jobId)).returning();
  if (j) {
    bus.thread(j.threadId, { type: "job.updated", job: jobDTO(j) });
    bus.user(j.userId, { type: "job.updated", job: jobDTO(j) });
  }
  return j ?? null;
}

class StopLoop extends Error {
  constructor(
    readonly status: "paused" | "cancelled" | "done" | "failed",
    readonly reason: string | null,
  ) {
    super(reason ?? status);
  }
}

function callSignature(c: ToolCallPart): string {
  return `${c.toolName}:${JSON.stringify(c.input)}`;
}

export async function runJob(jobId: string): Promise<void> {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  if (!job || job.status !== "queued") return;
  const thread = await getThread(job.userId, job.threadId);
  if (!thread) {
    await updateJob(jobId, { status: "failed", error: "Thread nicht gefunden", finishedAt: new Date() });
    return;
  }
  const [owner] = await db.select().from(user).where(eq(user.id, job.userId));
  const abort = new AbortController();
  aborters.set(jobId, abort);
  controls.delete(jobId);
  const userId = job.userId;
  const threadId = job.threadId;
  let current = (await updateJob(jobId, { status: "running", startedAt: job.startedAt ?? new Date(), pauseReason: null, error: null })) ?? job;
  await setThreadStatus(userId, threadId, "running");
  const settings = await getModelSettings();
  const monitor = settings.monitor;
  let consecutiveErrors = 0;
  const recentCalls: string[] = [];
  let finalStatus: "paused" | "cancelled" | "done" | "failed" = "done";
  let finalReason: string | null = null;

  try {
    let resolved;
    try {
      resolved = await resolveModel(userId, threadId, { provider: thread.provider, model: thread.model });
    } catch (err) {
      if (err instanceof ModelConfigError) throw new StopLoop("failed", err.message);
      throw err;
    }
    const provider = resolved.provider as ProviderId;
    const tools = await toolsForThread(userId, thread.permissionMode);
    const workspace = workspaceFor(userId, thread);

    let run: typeof workflowRuns.$inferSelect | null = null;
    let wf: typeof workflows.$inferSelect | null = null;
    if (current.workflowRunId) {
      run = (await db.select().from(workflowRuns).where(eq(workflowRuns.id, current.workflowRunId)))[0] ?? null;
      if (run) wf = (await db.select().from(workflows).where(eq(workflows.id, run.workflowId)))[0] ?? null;
      if (run && wf && run.status === "queued") {
        await db.update(workflowRuns).set({ status: "running" }).where(eq(workflowRuns.id, run.id));
        await addMessage({ userId, threadId, jobId, role: "user", kind: "workflow-step", parts: [{ type: "text", text: workflowStepText(wf, run, 0) }] });
        run = { ...run, status: "running" };
      }
    }

    while (true) {
      const control = controls.get(jobId);
      if (control === "cancel" || abort.signal.aborted) throw new StopLoop("cancelled", "Vom Nutzer abgebrochen");
      if (control === "pause") throw new StopLoop("paused", "Vom Nutzer pausiert");

      const budget = await budgetState(userId);
      if (budget.exceeded) throw new StopLoop("paused", budget.reason);

      const unread = await db
        .select()
        .from(inbox)
        .where(and(eq(inbox.threadId, threadId), isNull(inbox.readAt)))
        .orderBy(asc(inbox.createdAt));
      if (unread.length) {
        await db.update(inbox).set({ readAt: new Date(), jobId }).where(inArray(inbox.id, unread.map((u) => u.id)));
        if (current.step > 0) await addNotice(userId, threadId, jobId, "steering", unread.length === 1 ? "Neue Nachricht am Prüfpunkt gelesen" : `${unread.length} neue Nachrichten am Prüfpunkt gelesen`);
      }

      if (current.step >= current.maxSteps) throw new StopLoop("paused", `Maximal ${current.maxSteps} Schritte erreicht. Fortsetzen erlaubt weitere Schritte.`);

      const stepNo = current.step + 1;
      const system = await buildSystemPrompt({ userId, userName: owner?.name ?? "den Nutzer", thread, tools });
      const history = await threadHistory(threadId);
      const pending = await db.select({ messageId: inbox.messageId }).from(inbox).where(and(eq(inbox.threadId, threadId), isNull(inbox.readAt)));
      const exclude = new Set(pending.map((p) => p.messageId).filter((x): x is string => Boolean(x)));
      const prompt = await toModelPrompt(system, history, userId, provider, exclude);

      const msg = await addMessage({ userId, threadId, jobId, role: "assistant", kind: "chat", parts: [], model: resolved.modelId });
      let lastFlush = 0;
      const step = await runModelStep({
        model: resolved.model,
        prompt,
        tools,
        signal: abort.signal,
        onText: (delta) => bus.thread(threadId, { type: "message.delta", messageId: msg.id, delta }),
        onReasoning: (delta) => bus.thread(threadId, { type: "message.reasoning", messageId: msg.id, delta }),
        onPartsChanged: (parts) => {
          if (Date.now() - lastFlush > 300) {
            lastFlush = Date.now();
            void updateMessageParts(threadId, msg.id, parts);
          }
        },
      });
      const parts: MessagePart[] = step.parts;
      await updateMessageParts(threadId, msg.id, parts);
      const stepCost = await recordUsage({ userId, threadId, jobId, projectId: thread.projectId, provider, model: resolved.modelId, usage: step.usage });
      current =
        (await updateJob(jobId, {
          step: stepNo,
          costUsd: current.costUsd + stepCost,
          inputTokens: current.inputTokens + step.usage.inputTokens,
          outputTokens: current.outputTokens + step.usage.outputTokens,
        })) ?? current;

      if (step.error) {
        if (!parts.length) await updateMessageParts(threadId, msg.id, [{ type: "notice", kind: "error", text: step.error }]);
        throw new StopLoop("failed", step.error);
      }

      let stepErrors = 0;
      for (const call of step.toolCalls) {
        if (abort.signal.aborted) break;
        const ctx: ToolContext = {
          userId,
          threadId,
          jobId,
          projectId: thread.projectId,
          mode: thread.permissionMode,
          workspace,
          toolCallId: call.toolCallId,
          signal: abort.signal,
          emit: (e) => bus.thread(threadId, e),
          runner: () => runnerForThread(threadId, userId),
          box: () => ensureThreadBox(threadId, userId),
        };
        const started = Date.now();
        const result = await executeTool(ctx, call, tools);
        call.status = result.isError ? "error" : "done";
        call.output = result.output;
        call.summary = result.summary;
        call.isError = Boolean(result.isError);
        call.durationMs = Date.now() - started;
        if (result.fileIds?.length) call.fileIds = result.fileIds;
        if (result.preview) call.preview = result.preview;
        if (result.html) parts.push({ type: "html", id: call.toolCallId, title: result.html.title, html: result.html.html });
        if (result.isError) stepErrors++;
        recentCalls.push(callSignature(call));
        await updateMessageParts(threadId, msg.id, parts);
      }
      if (abort.signal.aborted) throw new StopLoop("cancelled", "Vom Nutzer abgebrochen");

      consecutiveErrors = step.toolCalls.length && stepErrors === step.toolCalls.length ? consecutiveErrors + 1 : 0;
      const tools_used = step.toolCalls.map((c) => c.toolName);
      const textOut = parts.filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text").map((p) => p.text).join(" ").trim();
      const summary = tools_used.length ? `Werkzeuge: ${tools_used.join(", ")}${stepErrors ? ` (${stepErrors} Fehler)` : ""}` : textOut.slice(0, 160) || "Antwort";
      const [cp] = await db
        .insert(jobCheckpoints)
        .values({ userId, jobId, step: stepNo, summary, costUsd: stepCost, tokens: step.usage.inputTokens + step.usage.outputTokens })
        .returning();
      if (cp) bus.thread(threadId, { type: "checkpoint", checkpoint: checkpointDTO(cp) });
      if (cp) void notify({ userId, kind: "checkpoint", title: thread.title, body: `Prüfpunkt ${stepNo}: ${summary}`, threadId, jobId });

      if (monitor.maxStepCostUsd > 0 && stepCost > monitor.maxStepCostUsd) {
        throw new StopLoop("paused", `Kostenspitze: Schritt ${stepNo} kostete ${stepCost.toFixed(2)} $ (Grenze ${monitor.maxStepCostUsd.toFixed(2)} $).`);
      }
      if (monitor.maxJobCostUsd > 0 && current.costUsd > monitor.maxJobCostUsd) {
        throw new StopLoop("paused", `Kostengrenze des Jobs erreicht: ${current.costUsd.toFixed(2)} $ (Grenze ${monitor.maxJobCostUsd.toFixed(2)} $).`);
      }
      if (consecutiveErrors >= monitor.maxConsecutiveErrors) {
        throw new StopLoop("paused", `Fehlerschleife: ${consecutiveErrors} Schritte hintereinander sind alle Werkzeugaufrufe gescheitert.`);
      }
      const tail = recentCalls.slice(-monitor.maxRepeatedCalls);
      if (tail.length === monitor.maxRepeatedCalls && tail.every((s) => s === tail[0])) {
        throw new StopLoop("paused", `Wiederholungsschleife: derselbe Werkzeugaufruf ${monitor.maxRepeatedCalls} Mal hintereinander.`);
      }

      if (step.toolCalls.length === 0) {
        const newMail = await db.select({ id: inbox.id }).from(inbox).where(and(eq(inbox.threadId, threadId), isNull(inbox.readAt)));
        if (newMail.length) continue;
        if (run && wf && run.currentStep < wf.steps.length - 1) {
          const next = run.currentStep + 1;
          await db.update(workflowRuns).set({ currentStep: next }).where(eq(workflowRuns.id, run.id));
          run = { ...run, currentStep: next };
          await addMessage({ userId, threadId, jobId, role: "user", kind: "workflow-step", parts: [{ type: "text", text: workflowStepText(wf, run, next) }] });
          continue;
        }
        if (step.finish === "length") throw new StopLoop("paused", "Die Antwort wurde wegen der Längenbegrenzung abgeschnitten.");
        throw new StopLoop("done", null);
      }
    }
  } catch (err) {
    if (err instanceof StopLoop) {
      finalStatus = err.status;
      finalReason = err.reason;
    } else if (abort.signal.aborted) {
      finalStatus = "cancelled";
      finalReason = "Vom Nutzer abgebrochen";
    } else {
      finalStatus = "failed";
      finalReason = err instanceof Error ? err.message : String(err);
      log.error({ err, jobId }, "Job fehlgeschlagen");
    }
  } finally {
    aborters.delete(jobId);
    controls.delete(jobId);
  }

  const terminal = finalStatus !== "paused";
  const finished = await updateJob(jobId, {
    status: finalStatus,
    pauseReason: finalStatus === "paused" ? finalReason : null,
    error: finalStatus === "failed" ? finalReason : null,
    finishedAt: terminal ? new Date() : null,
  });
  if (current.workflowRunId) {
    await db
      .update(workflowRuns)
      .set({ status: finalStatus, finishedAt: terminal ? new Date() : null })
      .where(eq(workflowRuns.id, current.workflowRunId));
  }
  const title = thread.title;
  if (finalStatus === "paused") {
    await addNotice(userId, threadId, jobId, finalReason?.includes("Budget") || finalReason?.includes("Limit von") ? "budget" : "paused", `Pausiert: ${finalReason ?? ""}`);
    await setThreadStatus(userId, threadId, "paused");
    await notify({ userId, kind: "paused", title: `Pausiert: ${title}`, body: finalReason ?? "Der Job wurde pausiert.", threadId, jobId });
  } else if (finalStatus === "failed") {
    await addNotice(userId, threadId, jobId, "error", finalReason ?? "Unbekannter Fehler");
    await setThreadStatus(userId, threadId, "error");
    await notify({ userId, kind: "error", title: `Fehler: ${title}`, body: finalReason ?? "Unbekannter Fehler", threadId, jobId });
  } else if (finalStatus === "cancelled") {
    await addNotice(userId, threadId, jobId, "cancelled", "Abgebrochen");
    await setThreadStatus(userId, threadId, "idle");
  } else {
    await setThreadStatus(userId, threadId, "idle");
    const secs = finished?.startedAt ? Math.round((Date.now() - finished.startedAt.getTime()) / 1000) : 0;
    await notify({ userId, kind: "done", title: `Fertig: ${title}`, body: `In ${secs} s und ${finished?.step ?? 0} Schritten erledigt.`, threadId, jobId });
  }
}
