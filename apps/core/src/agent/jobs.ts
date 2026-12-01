import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { approvals, files, inbox, jobs, messages, threads } from "@bibu/db";
import type { JobKind, MessagePart, ProviderId } from "@bibu/shared";
import { db, sysDb } from "../db";
import { assertNotKilled, killState } from "../services/killswitch";
import { approvalDTO, setApprovalResume } from "../services/approvals";
import { bus } from "../bus";
import { log } from "../log";
import { enqueueJob } from "../queue";
import { jobDTO, messageDTO, threadDTO } from "../services/dto";
import { budgetState } from "../services/budget";
import { getModelSettings } from "../services/settings";
import { resolveModel } from "../models/registry";
import { requestControl, isJobActive } from "./loop";
import { addMessage, addNotice, getThread, setThreadStatus, threadHistory, titleFrom, updateMessageParts } from "./threads";
import { runModelStep } from "./step";
import { recordUsage } from "./usage";
import { toModelPrompt } from "./convert";
import { ensureDefaultBot, getBots, mentionedBots, setPreview } from "../services/bots";

/** Adds Bots to the turns of a group chat: they answer one after the other. */
export async function queueTurns(userId: string, threadId: string, botIds: string[]): Promise<void> {
  if (!botIds.length) return;
  const t = await getThread(userId, threadId);
  if (!t) return;
  const next = [...t.turnQueue, ...botIds.filter((id) => !t.turnQueue.includes(id))];
  if (next.length !== t.turnQueue.length) await db.update(threads).set({ turnQueue: next }).where(eq(threads.id, threadId));
}

export async function activeJob(threadId: string) {
  const [j] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.threadId, threadId), inArray(jobs.status, ["queued", "running", "paused", "waiting"])))
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  return j ?? null;
}

/** All jobs of a chat that are not finished (several Bots can work at once). */
export async function activeJobs(threadId: string) {
  return db
    .select()
    .from(jobs)
    .where(and(eq(jobs.threadId, threadId), inArray(jobs.status, ["queued", "running", "paused", "waiting"])))
    .orderBy(desc(jobs.createdAt));
}

/** The unfinished job of one Bot in a chat. */
export async function activeJobFor(threadId: string, botId: string) {
  const [j] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.threadId, threadId), eq(jobs.botId, botId), inArray(jobs.status, ["queued", "running", "paused", "waiting"])))
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  return j ?? null;
}

/** Starts a turn for a Bot in a chat unless it is already working there. */
export async function startBotTurn(userId: string, threadId: string, botId: string, title: string) {
  if (await activeJobFor(threadId, botId)) return null;
  return createJob({ userId, threadId, kind: "chat", title, botId });
}

export async function createJob(opts: { userId: string; threadId: string; kind: JobKind; title: string; workflowRunId?: string | null; botId?: string | null; replyTo?: string | null; quietCleanup?: string[] | null }) {
  await assertNotKilled(opts.userId);
  const ms = await getModelSettings();
  const [j] = await db
    .insert(jobs)
    .values({
      userId: opts.userId,
      threadId: opts.threadId,
      kind: opts.kind,
      title: opts.title,
      maxSteps: ms.monitor.maxSteps,
      workflowRunId: opts.workflowRunId ?? null,
      botId: opts.botId ?? null,
      replyTo: opts.replyTo ?? null,
      quietCleanup: opts.quietCleanup ?? null,
    })
    .returning();
  if (!j) throw new Error("Job konnte nicht angelegt werden");
  bus.thread(opts.threadId, { type: "job.updated", job: jobDTO(j) });
  bus.user(opts.userId, { type: "job.updated", job: jobDTO(j) });
  await setThreadStatus(opts.userId, opts.threadId, "running");
  await enqueueJob(j.id);
  return j;
}

async function attachmentParts(userId: string, fileIds: string[]): Promise<MessagePart[]> {
  if (!fileIds.length) return [];
  const rows = await db.select().from(files).where(and(eq(files.userId, userId), inArray(files.id, fileIds)));
  return rows.map((f) => ({ type: "file", fileId: f.id, name: f.name, mediaType: f.mediaType, size: f.size }));
}

export class BudgetBlockedError extends Error {}

export async function submitUserMessage(opts: { userId: string; threadId: string; text: string; fileIds: string[]; kind?: JobKind }) {
  const thread = await getThread(opts.userId, opts.threadId);
  if (!thread) throw new Error("Thread nicht gefunden");
  await assertNotKilled(opts.userId);
  const budget = await budgetState(opts.userId);
  if (budget.exceeded) throw new BudgetBlockedError(budget.reason ?? "Budget erreicht");
  const parts: MessagePart[] = [...(opts.text.trim() ? [{ type: "text" as const, text: opts.text }] : []), ...(await attachmentParts(opts.userId, opts.fileIds))];
  if (!parts.length) throw new Error("Leere Nachricht");

  if (thread.title === "Neuer Thread" && opts.text.trim()) {
    const [t] = await db.update(threads).set({ title: titleFrom(opts.text) }).where(eq(threads.id, thread.id)).returning();
    if (t) {
      bus.thread(t.id, { type: "thread.updated", thread: threadDTO(t) });
      bus.user(opts.userId, { type: "thread.updated", thread: threadDTO(t) });
    }
  }

  if (opts.text.trim()) await setPreview(opts.userId, opts.threadId, `Du: ${opts.text}`);
  const members = await getBots(opts.userId, thread.botIds.length ? thread.botIds : thread.projectId ? [thread.projectId] : []);

  // Group chats: every Bot reads along and decides at the same time whether to answer. Each Bot
  // has its own job; a Bot that is already working gets the message at its next checkpoint.
  if (members.length > 1) {
    const m = await addMessage({ userId: opts.userId, threadId: opts.threadId, role: "user", kind: "chat", parts });
    // Bots that already work read it at their next checkpoint. Of the others only those start
    // that should answer: named with @Name, or picked by one short call without tools, so a
    // chat with many Bots does not start a full turn for each of them.
    const idle: typeof members = [];
    for (const b of members) if (!(await activeJobFor(opts.threadId, b.id))) idle.push(b);
    const answer = idle.length ? await pickResponders(opts.userId, thread, members, idle, opts.text) : [];
    let first: string | null = null;
    for (const b of members) {
      const running = await activeJobFor(opts.threadId, b.id);
      if (running) {
        await db.insert(inbox).values({ userId: opts.userId, threadId: opts.threadId, jobId: running.id, messageId: m.id, text: opts.text, queued: b.busyMode === "queue" });
        if (running.status === "paused") await resumeJob(opts.userId, running.id).catch(() => undefined);
        first ??= running.id;
      } else if (answer.some((x) => x.id === b.id)) {
        const job = await createJob({ userId: opts.userId, threadId: opts.threadId, kind: opts.kind ?? "chat", title: titleFrom(opts.text || "Aufgabe"), botId: b.id });
        first ??= job.id;
      }
    }
    return { message: m, jobId: first ?? "", mode: "job" as const };
  }

  const running = await activeJob(opts.threadId);
  // This Bot wants to finish first: the message waits and starts the next turn afterwards. Until
  // then it can be changed or deleted.
  if (running && members[0]?.busyMode === "queue" && running.status !== "paused") {
    const m = await addMessage({ userId: opts.userId, threadId: opts.threadId, jobId: running.id, role: "user", kind: "steering", parts });
    await db.insert(inbox).values({ userId: opts.userId, threadId: opts.threadId, jobId: running.id, messageId: m.id, text: opts.text, queued: true });
    return { message: m, jobId: running.id, mode: "queued" as const };
  }
  if (running && (running.status === "running" || running.status === "queued" || running.status === "waiting")) {
    const m = await addMessage({ userId: opts.userId, threadId: opts.threadId, jobId: running.id, role: "user", kind: "steering", parts });
    await db.insert(inbox).values({ userId: opts.userId, threadId: opts.threadId, jobId: running.id, messageId: m.id, text: opts.text });
    void reception(opts.userId, opts.threadId, running, opts.text).catch((err) => log.warn({ err }, "Empfang fehlgeschlagen"));
    return { message: m, jobId: running.id, mode: "steering" as const };
  }
  if (running && running.status === "paused") {
    const m = await addMessage({ userId: opts.userId, threadId: opts.threadId, jobId: running.id, role: "user", kind: "steering", parts });
    await db.insert(inbox).values({ userId: opts.userId, threadId: opts.threadId, jobId: running.id, messageId: m.id, text: opts.text });
    await resumeJob(opts.userId, running.id);
    return { message: m, jobId: running.id, mode: "resumed" as const };
  }
  const m = await addMessage({ userId: opts.userId, threadId: opts.threadId, role: "user", kind: "chat", parts });
  const job = await createJob({ userId: opts.userId, threadId: opts.threadId, kind: opts.kind ?? "chat", title: titleFrom(opts.text || "Aufgabe"), botId: members[0]?.id ?? thread.projectId });
  return { message: m, jobId: job.id, mode: "job" as const };
}

type Bot = Awaited<ReturnType<typeof getBots>>[number];

/** After a turn: messages that waited for it become normal messages and start the next turn. */
export async function startQueued(userId: string, job: typeof jobs.$inferSelect): Promise<void> {
  const waiting = await db
    .select()
    .from(inbox)
    .where(and(eq(inbox.jobId, job.id), eq(inbox.queued, true), isNull(inbox.readAt)))
    .orderBy(asc(inbox.createdAt));
  if (!waiting.length) return;
  const now = Date.now();
  await db.update(inbox).set({ readAt: new Date() }).where(inArray(inbox.id, waiting.map((w) => w.id)));
  for (const [i, w] of waiting.entries()) {
    if (!w.messageId) continue;
    const [m] = await db
      .update(messages)
      .set({ kind: "chat", jobId: null, createdAt: new Date(now + i) })
      .where(and(eq(messages.id, w.messageId), eq(messages.userId, userId)))
      .returning();
    if (m) bus.thread(job.threadId, { type: "message.updated", message: messageDTO(m) });
  }
  const last = waiting[waiting.length - 1]!;
  await createJob({ userId, threadId: job.threadId, kind: "chat", title: titleFrom(last.text || "Aufgabe"), botId: job.botId });
}

/** A message that still waits can be changed, sent right away, or taken back. */
export async function editQueued(userId: string, threadId: string, messageId: string, change: { text?: string; now?: boolean; remove?: boolean }): Promise<boolean> {
  const [row] = await db
    .select()
    .from(inbox)
    .where(and(eq(inbox.userId, userId), eq(inbox.threadId, threadId), eq(inbox.messageId, messageId), isNull(inbox.readAt)));
  if (!row) return false;
  if (change.remove) {
    await db.delete(inbox).where(eq(inbox.id, row.id));
    await db.delete(messages).where(and(eq(messages.id, messageId), eq(messages.userId, userId)));
    bus.thread(threadId, { type: "message.deleted", messageId });
    return true;
  }
  if (change.text !== undefined) {
    const [m] = await db.select().from(messages).where(and(eq(messages.id, messageId), eq(messages.userId, userId)));
    if (!m) return false;
    const parts = [...m.parts.filter((p) => p.type !== "text"), { type: "text" as const, text: change.text }];
    const [u] = await db.update(messages).set({ parts }).where(eq(messages.id, m.id)).returning();
    await db.update(inbox).set({ text: change.text }).where(eq(inbox.id, row.id));
    if (u) bus.thread(threadId, { type: "message.updated", message: messageDTO(u) });
  }
  if (change.now) await db.update(inbox).set({ queued: false }).where(eq(inbox.id, row.id));
  return true;
}

/** Which Bots of a group chat should answer a message: the ones named with @Name, otherwise a
 *  short call without tools decides from the roles and the last messages. On any problem all
 *  Bots read it, as before. */
async function pickResponders(userId: string, thread: NonNullable<Awaited<ReturnType<typeof getThread>>>, members: Bot[], idle: Bot[], text: string): Promise<Bot[]> {
  const named = mentionedBots(text, members);
  if (named.length) return named.filter((b) => idle.includes(b));
  if (idle.length <= 1 || !text.trim()) return idle;
  try {
    const resolved = await resolveModel(userId, `route-${thread.id}`, { provider: thread.provider, model: thread.model });
    const history = (await threadHistory(thread.id))
      .filter((r) => (r.kind === "chat" && r.role === "user") || r.kind === "say")
      .slice(-9, -1)
      .map((r) => {
        const who = r.role === "user" ? "Nutzer" : (members.find((b) => b.id === r.botId)?.name ?? "Bot");
        return `${who}: ${r.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim().slice(0, 400)}`;
      });
    const step = await runModelStep({
      model: resolved.model,
      prompt: [
        {
          role: "system",
          content: [
            "Du entscheidest, wer in einem Gruppenchat auf die neue Nachricht des Nutzers antwortet. Wähle nur Bots, die wirklich etwas beitragen: der passende Fachbot, bei einer Frage an alle alle, bei Smalltalk oder einem Danke einer oder keiner.",
            `Bots:\n${members.map((b) => `- ${b.name}${b.label.trim() ? `: ${b.label.trim()}` : ""}${b.instructions.trim() ? ` (${b.instructions.trim().replace(/\s+/g, " ").slice(0, 140)})` : ""}`).join("\n")}`,
            'Antworte nur mit JSON: {"answer": ["Name", …]}.',
          ].join("\n"),
        },
        { role: "user", content: [{ type: "text", text: `${history.length ? `Bisher:\n${history.join("\n")}\n\n` : ""}Neue Nachricht: ${text.slice(0, 2000)}` }] },
      ],
      tools: null,
      signal: AbortSignal.timeout(20_000),
      maxOutputTokens: 200,
      onText: () => undefined,
      onReasoning: () => undefined,
      onPartsChanged: () => undefined,
    });
    if (step.usage) await recordUsage({ userId, threadId: thread.id, jobId: null, projectId: thread.projectId, provider: resolved.provider as ProviderId, model: resolved.modelId, usage: step.usage }).catch(() => undefined);
    const raw = step.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    const json = /\{[\s\S]*\}/.exec(raw)?.[0];
    if (!json) return idle;
    const names = ((JSON.parse(json) as { answer?: unknown }).answer ?? []) as unknown[];
    const picked = idle.filter((b) => names.some((n) => typeof n === "string" && n.trim().toLowerCase() === b.name.toLowerCase()));
    log.info({ threadId: thread.id, picked: picked.map((b) => b.name) }, "Gruppenchat Routing");
    return picked;
  } catch (err) {
    log.warn({ err, threadId: thread.id }, "Routing fehlgeschlagen, alle Bots lesen mit");
    return idle;
  }
}

async function reception(userId: string, threadId: string, job: typeof jobs.$inferSelect, text: string): Promise<void> {
  const t = await getThread(userId, threadId);
  const resolved = await resolveModel(userId, `reception-${threadId}`, { provider: t?.provider, model: t?.model });
  const history = (await threadHistory(threadId)).filter((m) => (m.kind === "chat" && m.role === "user") || m.kind === "say" || m.kind === "steering").slice(-8);
  const textOnly = history.map((m) => ({ ...m, parts: m.parts.filter((p) => p.type === "text") }));
  const system = [
    "Du bist der Empfang von BibuWork. Der eigentliche Agent arbeitet gerade an einem Job und wird nicht unterbrochen.",
    `Aktueller Job: „${job.title}“, Schritt ${job.step} von höchstens ${job.maxSteps}, Status ${job.status}.`,
    "Antworte sofort in ein bis zwei kurzen Sätzen in der Sprache des Nutzers. Bestätige, dass die Nachricht beim nächsten Prüfpunkt an den Agenten geht.",
    "Einfache Fragen zum Stand kannst du direkt beantworten. Erfinde keine Ergebnisse. Wenn der Nutzer anhalten möchte, weise auf die Pause und Stopp Schaltflächen hin.",
  ].join("\n");
  const prompt = await toModelPrompt(system, textOnly, userId, resolved.provider as ProviderId, new Set());
  prompt.push({ role: "user", content: [{ type: "text", text }] });
  const msg = await addMessage({ userId, threadId, jobId: job.id, role: "assistant", kind: "reception", parts: [], model: resolved.modelId });
  const step = await runModelStep({
    model: resolved.model,
    prompt,
    tools: null,
    signal: AbortSignal.timeout(60_000),
    maxOutputTokens: 400,
    onText: (delta) => bus.thread(threadId, { type: "message.delta", messageId: msg.id, delta }),
    onReasoning: () => undefined,
    onPartsChanged: () => undefined,
  });
  const parts = step.parts.filter((p) => p.type === "text");
  await updateMessageParts(threadId, msg.id, parts.length ? parts : [{ type: "text", text: "Danke, ich gebe das beim nächsten Prüfpunkt weiter." }]);
  await recordUsage({ userId, threadId, jobId: job.id, projectId: null, provider: resolved.provider, model: resolved.modelId, usage: step.usage });
}

export async function pauseJob(userId: string, jobId: string) {
  const [j] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.userId, userId)));
  if (!j) throw new Error("Job nicht gefunden");
  if (j.status === "running" && isJobActive(jobId)) {
    requestControl(jobId, "pause");
    return j;
  }
  if (j.status === "queued" || j.status === "running") {
    const [u] = await db.update(jobs).set({ status: "paused", pauseReason: "Vom Nutzer pausiert" }).where(eq(jobs.id, jobId)).returning();
    if (u) {
      bus.thread(u.threadId, { type: "job.updated", job: jobDTO(u) });
      bus.user(userId, { type: "job.updated", job: jobDTO(u) });
      await setThreadStatus(userId, u.threadId, "paused");
    }
    return u ?? j;
  }
  return j;
}

export async function resumeJob(userId: string, jobId: string) {
  const [j] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.userId, userId)));
  if (!j) throw new Error("Job nicht gefunden");
  if (j.status !== "paused") return j;
  await assertNotKilled(userId);
  const budget = await budgetState(userId);
  if (budget.exceeded) throw new BudgetBlockedError(budget.reason ?? "Budget erreicht");
  const extra = j.step >= j.maxSteps ? { maxSteps: j.maxSteps + (await getModelSettings()).monitor.maxSteps } : {};
  const [u] = await db.update(jobs).set({ status: "queued", pauseReason: null, ...extra }).where(eq(jobs.id, jobId)).returning();
  if (!u) return j;
  bus.thread(u.threadId, { type: "job.updated", job: jobDTO(u) });
  bus.user(userId, { type: "job.updated", job: jobDTO(u) });
  await addNotice(userId, u.threadId, u.id, "resumed", "Fortgesetzt");
  await setThreadStatus(userId, u.threadId, "running");
  await enqueueJob(u.id);
  return u;
}

export async function cancelJob(userId: string, jobId: string) {
  const [j] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.userId, userId)));
  if (!j) throw new Error("Job nicht gefunden");
  if (isJobActive(jobId)) {
    requestControl(jobId, "cancel");
    return j;
  }
  if (["queued", "paused", "running", "waiting"].includes(j.status)) {
    const open = await db.update(approvals).set({ status: "expired", decidedAt: new Date() }).where(and(eq(approvals.jobId, jobId), eq(approvals.status, "pending"))).returning();
    for (const a of open) bus.thread(a.threadId, { type: "approval", approval: approvalDTO(a) });
    const [u] = await db.update(jobs).set({ status: "cancelled", finishedAt: new Date() }).where(eq(jobs.id, jobId)).returning();
    if (u) {
      bus.thread(u.threadId, { type: "job.updated", job: jobDTO(u) });
      bus.user(userId, { type: "job.updated", job: jobDTO(u) });
      await addNotice(userId, u.threadId, u.id, "cancelled", "Abgebrochen");
      await setThreadStatus(userId, u.threadId, "idle");
    }
    return u ?? j;
  }
  return j;
}

export async function recoverJobs(): Promise<void> {
  const stuck = await sysDb.select().from(jobs).where(eq(jobs.status, "running"));
  for (const j of stuck) {
    await sysDb.update(jobs).set({ status: "queued" }).where(eq(jobs.id, j.id));
    await enqueueJob(j.id);
    log.info({ jobId: j.id }, "Job nach Neustart wieder eingereiht");
  }
  const queued = await sysDb.select({ id: jobs.id }).from(jobs).where(eq(jobs.status, "queued"));
  for (const j of queued) await enqueueJob(j.id);
}

export async function startThreadTask(opts: {
  userId: string;
  title: string;
  prompt: string;
  projectId: string | null;
  permissionMode: "text" | "browser" | "full" | "screen";
  threadId?: string | null;
  kind: JobKind;
  noticeText?: string;
  quiet?: boolean;
}) {
  let thread = opts.threadId ? await getThread(opts.userId, opts.threadId) : null;
  if (!thread) {
    const home = opts.projectId ?? (await ensureDefaultBot(opts.userId)).id;
    const [t] = await db
      .insert(threads)
      .values({ userId: opts.userId, projectId: home, botIds: [home], title: opts.title.slice(0, 120), permissionMode: opts.permissionMode })
      .returning();
    if (!t) throw new Error("Thread konnte nicht angelegt werden");
    thread = t;
    bus.user(opts.userId, { type: "thread.updated", thread: threadDTO(t) });
  }
  const notice = opts.noticeText ? await addNotice(opts.userId, thread.id, null, "trigger", opts.noticeText) : null;
  const running = await activeJob(thread.id);
  if (running) {
    const m = await addMessage({ userId: opts.userId, threadId: thread.id, jobId: running.id, role: "user", kind: "steering", parts: [{ type: "text", text: opts.prompt }] });
    await db.insert(inbox).values({ userId: opts.userId, threadId: thread.id, jobId: running.id, messageId: m.id, text: opts.prompt });
    if (running.status === "paused") await resumeJob(opts.userId, running.id).catch(() => undefined);
    return { threadId: thread.id, jobId: running.id };
  }
  const trigger = await addMessage({ userId: opts.userId, threadId: thread.id, role: "user", kind: "trigger", parts: [{ type: "text", text: opts.prompt }] });
  const job = await createJob({ userId: opts.userId, threadId: thread.id, kind: opts.kind, title: opts.title, quietCleanup: opts.quiet ? [trigger.id, ...(notice ? [notice.id] : [])] : null });
  return { threadId: thread.id, jobId: job.id };
}

export async function resumeAfterApproval(userId: string, jobId: string): Promise<void> {
  const [j] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.userId, userId)));
  if (!j || j.status !== "waiting") return;
  const kill = await killState(userId);
  if (kill.active) return;
  const [u] = await db.update(jobs).set({ status: "queued" }).where(and(eq(jobs.id, jobId), eq(jobs.status, "waiting"))).returning();
  if (!u) return;
  bus.thread(u.threadId, { type: "job.updated", job: jobDTO(u) });
  bus.user(userId, { type: "job.updated", job: jobDTO(u) });
  await setThreadStatus(userId, u.threadId, "running");
  await enqueueJob(u.id);
}

setApprovalResume(resumeAfterApproval);
