import { and, desc, eq, gt } from "drizzle-orm";
import { inbox, jobs, messages, threads } from "@bibu/db";
import type { MessagePart } from "@bibu/shared";
import { db } from "../db";
import { log } from "../log";
import { getBot, getBots, mentionedBots } from "../services/bots";
import { activeJob, createJob, queueTurns } from "./jobs";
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
  const running = await activeJob(threadId);
  if (running) {
    const m = await addMessage({ userId, threadId, jobId: running.id, role: "user", kind: "bot", botId: from?.id ?? null, parts });
    await db.insert(inbox).values({ userId, threadId, jobId: running.id, messageId: m.id, text });
    return;
  }
  await addMessage({ userId, threadId, role: "user", kind: "bot", botId: from?.id ?? null, parts });
  await createJob({ userId, threadId, kind: "chat", title: `Antwort von ${from?.name ?? "einem Bot"}`, botId: asker.id });
}

export async function afterTurn(userId: string, jobId: string, status: "paused" | "waiting" | "cancelled" | "done" | "failed"): Promise<void> {
  if (status === "paused" || status === "waiting") return;
  try {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
    if (!job) return;
    await replyToAsker(userId, job, status);
    const thread = await getThread(userId, job.threadId);
    if (!thread) return;
    if (status !== "done") {
      if (thread.turnQueue.length) await db.update(threads).set({ turnQueue: [] }).where(eq(threads.id, thread.id));
      return;
    }
    if (thread.botIds.length > 1) {
      const me = job.botId ?? thread.projectId;
      const members = await getBots(userId, thread.botIds);
      const named = mentionedBots(await finalText(job.id), members).filter((b) => b.id !== me);
      if (named.length && (await chainLength(thread.id)) < MAX_CHAIN) await queueTurns(userId, thread.id, named.map((b) => b.id));
    }
    const fresh = await getThread(userId, thread.id);
    if (!fresh?.turnQueue.length || (await activeJob(fresh.id))) return;
    const [next, ...rest] = fresh.turnQueue;
    await db.update(threads).set({ turnQueue: rest }).where(eq(threads.id, fresh.id));
    if (!next || !fresh.botIds.includes(next)) return;
    await createJob({ userId, threadId: fresh.id, kind: "chat", title: job.title, botId: next });
  } catch (err) {
    log.warn({ err, jobId }, "Nächster Zug im Chat fehlgeschlagen");
  }
}
