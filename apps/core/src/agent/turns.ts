import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { inbox, jobs, messages, threads } from "@bibu/db";
import type { MessagePart } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import { getBot, getBots, mentionedBots } from "../services/bots";
import { activeJobFor, createJob, startBotTurn, startQueued } from "./jobs";
import { countTurnForReview } from "./memory-review";
import { addMessage, getThread } from "./threads";

// What happens after a Bot finished its turn: in a group chat the Bots it named with @Name answer
// next, and when another Bot had asked (message_bot), the answer goes back to that Bot.

/** Bots may hand over to each other this many times per message of the user. */
const MAX_CHAIN = 8;

async function finalText(jobId: string): Promise<string> {
  // What the Bot said in the chat (send_message); older runs without it: its last text.
  const said = await db
    .select()
    .from(messages)
    .where(and(eq(messages.jobId, jobId), eq(messages.kind, "say")))
    .orderBy(desc(messages.createdAt))
    .limit(20);
  if (said.length)
    return said
      .reverse()
      .map((r) => r.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n"))
      .join("\n")
      .trim();
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.jobId, jobId), eq(messages.role, "assistant"), eq(messages.kind, "chat")))
    .orderBy(desc(messages.createdAt))
    .limit(6);
  for (const r of rows) {
    const text = r.parts
      .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
      .map((p) => p.text)
      .join("\n")
      .trim();
    if (text) return text;
  }
  return "";
}

/** Turns of Bots since the user last wrote in the chat. */
async function chainLength(threadId: string): Promise<number> {
  const [lastUser] = await db
    .select({ at: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.threadId, threadId), eq(messages.role, "user"), eq(messages.kind, "chat")))
    .orderBy(desc(messages.createdAt))
    .limit(1);
  if (!lastUser) return 0;
  return (await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.threadId, threadId), gt(jobs.createdAt, lastUser.at)))).length;
}

async function replyToAsker(userId: string, job: typeof jobs.$inferSelect, status: string): Promise<void> {
  if (!job.replyTo) return;
  const [threadId, askerId] = job.replyTo.split(":");
  if (!threadId || !askerId) return;
  const [target, asker, from] = await Promise.all([getThread(userId, threadId), getBot(userId, askerId), job.botId ? getBot(userId, job.botId) : null]);
  if (!target || !asker) return;
  const text =
    status === "done"
      ? (await finalText(job.id)) || "(Fertig, ohne Antworttext.)"
      : `Konnte den Auftrag nicht abschließen (${status === "failed" ? `Fehler: ${job.error ?? "unbekannt"}` : "abgebrochen"}).`;
  const parts: MessagePart[] = [{ type: "text", text }];
  const running = await activeJobFor(threadId, asker.id);
  if (running) {
    const m = await addMessage({ userId, threadId, jobId: running.id, role: "user", kind: "bot", botId: from?.id ?? null, parts });
    await db.insert(inbox).values({ userId, threadId, jobId: running.id, messageId: m.id, text });
    return;
  }
  await addMessage({ userId, threadId, role: "user", kind: "bot", botId: from?.id ?? null, parts });
  await createJob({ userId, threadId, kind: "chat", title: `Antwort von ${from?.name ?? "einem Bot"}`, botId: asker.id });
}

async function cleanQuietRun(userId: string, job: typeof jobs.$inferSelect): Promise<void> {
  const said = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.jobId, job.id), eq(messages.kind, "say"))).limit(1);
  if (said.length) return;
  const own = await db.select({ id: messages.id }).from(messages).where(eq(messages.jobId, job.id));
  const ids = [...own.map((m) => m.id), ...(job.quietCleanup ?? [])];
  if (!ids.length) return;
  await db.delete(messages).where(and(eq(messages.userId, userId), inArray(messages.id, ids)));
  for (const id of ids) bus.thread(job.threadId, { type: "message.deleted", messageId: id });
  // A chat that was only made for this run (and is empty now) goes away as well.
  const left = await db.select({ id: messages.id }).from(messages).where(eq(messages.threadId, job.threadId)).limit(1);
  if (!left.length) {
    await db.delete(threads).where(and(eq(threads.id, job.threadId), eq(threads.userId, userId), eq(threads.kind, "chat")));
    bus.user(userId, { type: "thread.deleted", threadId: job.threadId });
  }
  log.info({ jobId: job.id, removed: ids.length }, "Stiller Lauf ohne Neuigkeiten");
}

export async function afterTurn(userId: string, jobId: string, status: "paused" | "waiting" | "cancelled" | "done" | "failed"): Promise<void> {
  if (status === "paused" || status === "waiting") return;
  try {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
    if (!job) return;
    // A Bot that was written to directly (message_bot) answers the Bot that asked.
    await replyToAsker(userId, job, status);
    // A quiet run (routine) that had nothing to say leaves no trace in the chat.
    if (status === "done" && job.quietCleanup) await cleanQuietRun(userId, job);
    // Messages that waited for this turn start the next one.
    await startQueued(userId, job);
    // The memory keeps itself up to date every few turns.
    if (status === "done" && job.botId) await countTurnForReview(userId, job.botId, job.threadId);
  } catch (err) {
    log.warn({ err, jobId }, "Antwort an den fragenden Bot fehlgeschlagen");
  }
}

/** A Bot wrote in a chat: the Bots named there with @Name get it right away (they start, or read it
 *  at their next checkpoint). Bots handing over to each other stop after MAX_CHAIN turns. */
export async function wakeMentioned(userId: string, threadId: string, fromBotId: string | null, messageId: string, text: string): Promise<string[]> {
  const thread = await getThread(userId, threadId);
  if (!thread || thread.botIds.length < 2) return [];
  const members = await getBots(userId, thread.botIds);
  const named = mentionedBots(text, members).filter((b) => b.id !== fromBotId);
  if (!named.length || (await chainLength(threadId)) >= MAX_CHAIN) return [];
  for (const b of named) {
    const running = await activeJobFor(threadId, b.id);
    if (running) await db.insert(inbox).values({ userId, threadId, jobId: running.id, messageId, text });
    else await startBotTurn(userId, threadId, b.id, text.slice(0, 80));
  }
  return named.map((b) => b.name);
}
