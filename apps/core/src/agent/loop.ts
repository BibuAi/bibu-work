import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { inbox, jobCheckpoints, jobs, messages, user, workflowRuns, workflows } from "@bibu/db";
import type { MessagePart, ProviderId, ToolCallPart } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import { ModelConfigError, resolveModel } from "../models/registry";
import { notForSubagents, toolsForThread } from "../tools/registry";
import { executeTool } from "../tools/execute";
import type { ToolContext } from "../tools/types";
import { ensureBotBox, runnerForBot } from "../services/workspace";
import { screenAllowed, stopScreenSession } from "../services/screen";
import { budgetState } from "../services/budget";
import { getModelSettings } from "../services/settings";
import { notify } from "../services/notify";
import { killState, setKillAbort } from "../services/killswitch";
import { approvalForCall } from "../services/approvals";
import { checkpointDTO, jobDTO } from "../services/dto";
import { projectWorkspace } from "@bibu/shared";
import { buildSystemPrompt } from "./prompt";
import { toModelPrompt } from "./convert";
import { runModelStep } from "./step";
import { recordUsage } from "./usage";
import { addMessage, addNotice, getThread, setThreadStatus, settleThreadStatus, threadHistory, updateMessageParts } from "./threads";
import { workflowStepText } from "./workflow-text";
import { isDelegated, runDelegatedStep, type DelegatedResult } from "./delegate";
import { ensureDefaultBot, getBot, listBots, setPreview } from "../services/bots";
import { compactIfNeeded } from "./compact";
import { afterTurn } from "./turns";

type Control = "pause" | "cancel";
const controls = new Map<string, Control>();
const aborters = new Map<string, AbortController>();

export function requestControl(jobId: string, c: Control): void {
  controls.set(jobId, c);
  if (c === "cancel") aborters.get(jobId)?.abort();
}

setKillAbort((jobId) => requestControl(jobId, "cancel"));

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
    readonly status: "paused" | "waiting" | "cancelled" | "done" | "failed",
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
  // The Bot that answers: the one of the job, else the home Bot of the chat.
  const bot = (job.botId ? await getBot(userId, job.botId) : null) ?? (thread.projectId ? await getBot(userId, thread.projectId) : null) ?? (await ensureDefaultBot(userId));
  const allBots = await listBots(userId);
  const botNames = new Map(allBots.map((b) => [b.id, b.name]));
  const membersOf = (t: typeof thread) => {
    const ids = t.botIds.length ? t.botIds : [bot.id];
    const list = allBots.filter((b) => ids.includes(b.id));
    return list.some((b) => b.id === bot.id) ? list : [bot, ...list];
  };
  if (!job.botId) await db.update(jobs).set({ botId: bot.id }).where(eq(jobs.id, jobId));
  let current = (await updateJob(jobId, { status: "running", startedAt: job.startedAt ?? new Date(), pauseReason: null, error: null })) ?? job;
  await setThreadStatus(userId, threadId, "running");
  const settings = await getModelSettings();
  const monitor = settings.monitor;
  let consecutiveErrors = 0;
  // A reaction is an answer too: then plain text is not turned into a message.
  let reacted = false;
  const recentCalls: string[] = [];
  // What the provider counted for the last call: when it nears the window, the chat is summarized.
  let lastInputTokens = 0;
  let finalStatus: "paused" | "waiting" | "cancelled" | "done" | "failed";
  let finalReason: string | null;

  try {
    let resolved;
    try {
      // In a group each Bot can bring its own model; otherwise the chat decides.
      const pref = thread.botIds.length > 1 && bot.provider ? { provider: bot.provider, model: bot.model } : { provider: thread.provider, model: thread.model };
      resolved = await resolveModel(userId, threadId, pref);
    } catch (err) {
      if (err instanceof ModelConfigError) throw new StopLoop("failed", err.message);
      throw err;
    }
    const provider = resolved.provider as ProviderId;
    // No permission modes: every Bot has all tools. Screen control needs a VM with a desktop,
    // switched on in the Bot's settings. The tools run in the answering Bot's own VM.
    const mode: typeof thread.permissionMode = bot.screen ? "screen" : "full";
    let liveThread = thread;
    const privat = bot.private;
    const loadTools = async () => {
      const all = await toolsForThread(userId, mode, { privat, screen: bot.screen && (await screenAllowed(userId)) });
      if (thread.kind === "sub") for (const name of notForSubagents) all.delete(name);
      return all;
    };
    const tools = await loadTools();
    const workspace = projectWorkspace(userId, bot.id);

    const makeCtx = (toolCallId: string): ToolContext => ({
      userId,
      threadId,
      jobId,
      projectId: bot.id,
      botId: bot.id,
      boxKey: bot.id,
      mode,
      workspace,
      toolCallId,
      signal: abort.signal,
      emit: (e) => bus.thread(threadId, e),
      runner: () => runnerForBot(userId, bot.id),
      box: () => ensureBotBox(userId, bot.id),
    });

    const runCalls = async (calls: ToolCallPart[], parts: MessagePart[], messageId: string): Promise<{ errors: number; waiting: boolean }> => {
      let errors = 0;
      for (const call of calls) {
        if (abort.signal.aborted) break;
        if (call.status === "done" || call.status === "error") continue;
        if (call.status === "waiting" && call.approvalId) {
          const a = await approvalForCall(threadId, call.toolCallId);
          if (a?.status === "pending") return { errors, waiting: true };
          if (!a || a.status === "denied" || a.status === "expired") {
            call.status = "error";
            call.isError = true;
            call.output = a?.status === "expired" ? "Freigabe abgelaufen, der Aufruf wurde nicht ausgeführt." : "Vom Nutzer abgelehnt, der Aufruf wurde nicht ausgeführt.";
            errors++;
            await updateMessageParts(threadId, messageId, parts);
            continue;
          }
        }
        const started = Date.now();
        const result = await executeTool(makeCtx(call.toolCallId), call, tools);
        if (result.awaiting) {
          call.status = "waiting";
          call.approvalId = result.awaiting.approvalId;
          call.output = result.output;
          for (const rest of calls.slice(calls.indexOf(call) + 1)) if (rest.status === "running") rest.status = "pending";
          await updateMessageParts(threadId, messageId, parts);
          return { errors, waiting: true };
        }
        call.status = result.isError ? "error" : "done";
        call.output = result.output;
        call.summary = result.summary;
        call.isError = Boolean(result.isError);
        call.durationMs = Date.now() - started;
        if (result.fileIds?.length) call.fileIds = result.fileIds;
        if (result.preview) call.preview = result.preview;
        if (result.html) parts.push({ type: "html", id: call.toolCallId, title: result.html.title, html: result.html.html });
        if (result.isError) errors++;
        recentCalls.push(callSignature(call));
        await updateMessageParts(threadId, messageId, parts);
      }
      return { errors, waiting: false };
    };

    const [lastMsg] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.jobId, jobId), eq(messages.role, "assistant"), eq(messages.kind, "chat")))
      .orderBy(desc(messages.createdAt))
      .limit(1);
    if (lastMsg) {
      const open = lastMsg.parts.filter((p): p is ToolCallPart => p.type === "tool-call" && (p.status === "waiting" || p.status === "pending"));
      if (open.length) {
        const res = await runCalls(open, lastMsg.parts, lastMsg.id);
        if (res.waiting) throw new StopLoop("waiting", "Wartet auf Freigabe");
        if (abort.signal.aborted) throw new StopLoop("cancelled", "Vom Nutzer abgebrochen");
      }
    }

    let run: typeof workflowRuns.$inferSelect | null = null;
    let wf: typeof workflows.$inferSelect | null = null;
    if (current.workflowRunId) {
      run = (await db.select().from(workflowRuns).where(eq(workflowRuns.id, current.workflowRunId)))[0] ?? null;
      if (run) wf = (await db.select().from(workflows).where(eq(workflows.id, run.workflowId)))[0] ?? null;
    }

    const enterStep = async (index: number): Promise<"inline" | "finished"> => {
      if (!run || !wf) return "finished";
      for (let i = index; i < wf.steps.length; i++) {
        if (i !== run.currentStep) {
          await db.update(workflowRuns).set({ currentStep: i }).where(eq(workflowRuns.id, run.id));
          run = { ...run, currentStep: i };
        }
        const st = wf.steps[i];
        if (!st) break;
        if (!isDelegated(st)) {
          await addMessage({ userId, threadId, jobId, role: "user", kind: "workflow-step", parts: [{ type: "text", text: workflowStepText(wf, run, i) }] });
          return "inline";
        }
        await addNotice(userId, threadId, jobId, "checkpoint", `Schritt ${i + 1} „${st.title}“ läuft in einem eigenen Thread${st.runnerLabels.length ? ` auf einem Runner mit ${st.runnerLabels.join(", ")}` : ""}.`);
        let result: DelegatedResult;
        try {
          result = await runDelegatedStep({ userId, parentThreadId: threadId, parentJobId: jobId, wf, run, index: i, signal: abort.signal });
        } catch (err) {
          if (abort.signal.aborted) throw new StopLoop("cancelled", "Vom Nutzer abgebrochen");
          throw new StopLoop("failed", `Schritt ${i + 1} „${st.title}“: ${err instanceof Error ? err.message : String(err)}`);
        }
        await addMessage({
          userId,
          threadId,
          jobId,
          role: "user",
          kind: "workflow-step",
          parts: [{ type: "text", text: `Ergebnis von Schritt ${i + 1} „${st.title}“ (Runner ${result.runnerName}, Thread ${result.childThreadId}):\n${result.text}` }],
        });
      }
      return "finished";
    };

    if (run && wf && run.status === "queued") {
      await db.update(workflowRuns).set({ status: "running" }).where(eq(workflowRuns.id, run.id));
      run = { ...run, status: "running" };
      if ((await enterStep(0)) === "finished") throw new StopLoop("done", null);
    }

    while (true) {
      const control = controls.get(jobId);
      if (control === "cancel" || abort.signal.aborted) throw new StopLoop("cancelled", "Vom Nutzer abgebrochen");
      if (control === "pause") throw new StopLoop("paused", "Vom Nutzer pausiert");

      const kill = await killState(userId);
      if (kill.active) throw new StopLoop("cancelled", kill.reason);

      const budget = await budgetState(userId);
      if (budget.exceeded) throw new StopLoop("paused", budget.reason);

      const fresh = await getThread(userId, threadId);
      if (fresh) liveThread = fresh;

      const unread = await db
        .select()
        .from(inbox)
        .where(and(eq(inbox.threadId, threadId), eq(inbox.jobId, jobId), isNull(inbox.readAt), eq(inbox.queued, false)))
        .orderBy(asc(inbox.createdAt));
      if (unread.length) {
        await db.update(inbox).set({ readAt: new Date(), jobId }).where(inArray(inbox.id, unread.map((u) => u.id)));
        if (current.step > 0) await addNotice(userId, threadId, jobId, "steering", unread.length === 1 ? "Neue Nachricht am Prüfpunkt gelesen" : `${unread.length} neue Nachrichten am Prüfpunkt gelesen`);
      }

      if (current.step >= current.maxSteps) throw new StopLoop("paused", `Maximal ${current.maxSteps} Schritte erreicht. Fortsetzen erlaubt weitere Schritte.`);

      const stepNo = current.step + 1;
      const system = await buildSystemPrompt({ userId, userName: owner?.name ?? "den Nutzer", thread: liveThread, tools, bot, members: membersOf(liveThread), allBots });
      let history = await threadHistory(threadId);
      const compacted = await compactIfNeeded({ userId, threadId, jobId, rows: history, model: resolved.model, modelId: resolved.modelId, userName: owner?.name ?? "Nutzer", botNames, signal: abort.signal, lastInputTokens });
      if (compacted) {
        if (compacted.usage) await recordUsage({ userId, threadId, jobId, projectId: bot.id, provider, model: resolved.modelId, usage: compacted.usage });
        history = await threadHistory(threadId);
        lastInputTokens = 0;
        if (compacted.tooLong) throw new StopLoop("paused", "Der Verlauf ist auch zusammengefasst noch zu lang für das Modell. Starte einen neuen Chat oder wähle ein Modell mit größerem Kontext.");
      }
      // Messages waiting in the inbox of any Bot's job in this chat are shown at that job's checkpoint.
      const pending = await db.select({ messageId: inbox.messageId }).from(inbox).where(and(eq(inbox.threadId, threadId), eq(inbox.jobId, jobId), isNull(inbox.readAt)));
      const exclude = new Set(pending.map((p) => p.messageId).filter((x): x is string => Boolean(x)));
      const prompt = await toModelPrompt(system, history, userId, provider, exclude, { botId: bot.id, names: botNames });

      const msg = await addMessage({ userId, threadId, jobId, botId: bot.id, role: "assistant", kind: "chat", parts: [], model: resolved.modelId });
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
      const stepCost = await recordUsage({ userId, threadId, jobId, projectId: bot.id, provider, model: resolved.modelId, usage: step.usage });
      lastInputTokens = step.usage.inputTokens + step.usage.cachedInputTokens;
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

      if (step.toolCalls.some((c) => c.toolName === "react")) reacted = true;
      const callResult = await runCalls(step.toolCalls, parts, msg.id);
      const stepErrors = callResult.errors;
      if (callResult.waiting) throw new StopLoop("waiting", "Wartet auf Freigabe");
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

      if (step.toolCalls.length === 0 && thread.kind !== "sub") {
        const said = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.jobId, jobId), eq(messages.kind, "say"))).limit(1);
        if (!said.length && !reacted && thread.kind === "dm" && textOut) {
          await addMessage({ userId, threadId, jobId, botId: bot.id, role: "assistant", kind: "say", parts: [{ type: "text", text: textOut }] });
          await setPreview(userId, threadId, `${bot.name}: ${textOut}`);
        }
      }
      if (step.toolCalls.length === 0) {
        const newMail = await db.select({ id: inbox.id }).from(inbox).where(and(eq(inbox.threadId, threadId), eq(inbox.jobId, jobId), isNull(inbox.readAt), eq(inbox.queued, false)));
        if (newMail.length) continue;
        if (run && wf && run.currentStep < wf.steps.length - 1) {
          if ((await enterStep(run.currentStep + 1)) === "inline") continue;
          throw new StopLoop("done", null);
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

  const terminal = finalStatus !== "paused" && finalStatus !== "waiting";
  if (finalStatus === "cancelled" || finalStatus === "failed") stopScreenSession(threadId, finalStatus === "cancelled" ? "Job abgebrochen" : "Job fehlgeschlagen");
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
  if (finalStatus === "waiting") {
    await settleThreadStatus(userId, threadId, "waiting", jobId);
  } else if (finalStatus === "paused") {
    await addNotice(userId, threadId, jobId, finalReason?.includes("Budget") || finalReason?.includes("Limit von") ? "budget" : "paused", `Pausiert: ${finalReason ?? ""}`);
    await settleThreadStatus(userId, threadId, "paused", jobId);
    await notify({ userId, kind: "paused", title: `Pausiert: ${title}`, body: finalReason ?? "Der Job wurde pausiert.", threadId, jobId });
  } else if (finalStatus === "failed") {
    await addNotice(userId, threadId, jobId, "error", finalReason ?? "Unbekannter Fehler");
    await settleThreadStatus(userId, threadId, "error", jobId);
    await notify({ userId, kind: "error", title: `Fehler: ${title}`, body: finalReason ?? "Unbekannter Fehler", threadId, jobId });
  } else if (finalStatus === "cancelled") {
    await addNotice(userId, threadId, jobId, "cancelled", "Abgebrochen");
    await settleThreadStatus(userId, threadId, "idle", jobId);
  } else {
    await settleThreadStatus(userId, threadId, "idle", jobId);
    const secs = finished?.startedAt ? Math.round((Date.now() - finished.startedAt.getTime()) / 1000) : 0;
    // Tell the user what the Bot said, like a messenger; silent turns stay silent.
    const [lastSay] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.jobId, jobId), eq(messages.kind, "say")))
      .orderBy(desc(messages.createdAt))
      .limit(1);
    const sayText = lastSay?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();
    if (sayText && thread.kind !== "sub") await notify({ userId, kind: "done", title: thread.kind === "dm" ? bot.name : `${bot.name} in ${title}`, body: sayText.slice(0, 300), threadId, jobId });
    else if (!sayText && thread.kind !== "sub" && secs > 120) await notify({ userId, kind: "done", title: `Fertig: ${title}`, body: `${bot.name} hat in ${secs} s gearbeitet.`, threadId, jobId });
  }
  await afterTurn(userId, jobId, finalStatus);
}
