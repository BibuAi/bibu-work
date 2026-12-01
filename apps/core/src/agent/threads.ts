import { and, asc, eq } from "drizzle-orm";
import { messages, threads } from "@bibu/db";
import type { MessageKind, MessagePart, MessageRole, ThreadStatus } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { messageDTO, threadDTO } from "../services/dto";

export async function getThread(userId: string, threadId: string) {
  const [t] = await db.select().from(threads).where(and(eq(threads.id, threadId), eq(threads.userId, userId)));
  return t ?? null;
}

export async function setThreadStatus(userId: string, threadId: string, status: ThreadStatus): Promise<void> {
  const [t] = await db
    .update(threads)
    .set({ status, lastActivityAt: new Date(), updatedAt: new Date() })
    .where(and(eq(threads.id, threadId), eq(threads.userId, userId)))
    .returning();
  if (t) {
    bus.thread(threadId, { type: "thread.updated", thread: threadDTO(t) });
    bus.user(userId, { type: "thread.updated", thread: threadDTO(t) });
  }
}

/** After one job ended or paused: the chat shows the state of the jobs still going, if any. */
export async function settleThreadStatus(userId: string, threadId: string, own: ThreadStatus, endedJobId: string): Promise<void> {
  const { jobs } = await import("@bibu/db");
  const { inArray, ne } = await import("drizzle-orm");
  const others = await db
    .select({ status: jobs.status })
    .from(jobs)
    .where(and(eq(jobs.threadId, threadId), ne(jobs.id, endedJobId), inArray(jobs.status, ["queued", "running", "paused", "waiting"])));
  const st = others.map((o) => o.status);
  const status: ThreadStatus = st.some((x) => x === "running" || x === "queued") ? "running" : st.includes("waiting") ? "waiting" : own === "error" ? "error" : st.includes("paused") ? "paused" : own;
  await setThreadStatus(userId, threadId, status);
}

export async function touchThread(userId: string, threadId: string): Promise<void> {
  const [t] = await db.update(threads).set({ lastActivityAt: new Date() }).where(eq(threads.id, threadId)).returning();
  if (t) bus.user(userId, { type: "thread.updated", thread: threadDTO(t) });
}

export async function addMessage(opts: {
  userId: string;
  threadId: string;
  jobId?: string | null;
  botId?: string | null;
  role: MessageRole;
  kind?: MessageKind;
  parts: MessagePart[];
  model?: string | null;
}) {
  const [m] = await db
    .insert(messages)
    .values({ userId: opts.userId, threadId: opts.threadId, jobId: opts.jobId ?? null, botId: opts.botId ?? null, role: opts.role, kind: opts.kind ?? "chat", parts: opts.parts, model: opts.model ?? null })
    .returning();
  if (!m) throw new Error("Nachricht konnte nicht gespeichert werden");
  bus.thread(opts.threadId, { type: "message.created", message: messageDTO(m) });
  return m;
}

export async function updateMessageParts(threadId: string, messageId: string, parts: MessagePart[]) {
  const [m] = await db.update(messages).set({ parts }).where(eq(messages.id, messageId)).returning();
  if (m) bus.thread(threadId, { type: "message.updated", message: messageDTO(m) });
  return m ?? null;
}

export async function addNotice(userId: string, threadId: string, jobId: string | null, kind: Extract<MessagePart, { type: "notice" }>["kind"], text: string) {
  return addMessage({ userId, threadId, jobId, role: "assistant", kind: "notice", parts: [{ type: "notice", kind, text }] });
}

export async function threadHistory(threadId: string) {
  return db.select().from(messages).where(eq(messages.threadId, threadId)).orderBy(asc(messages.createdAt));
}

export function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Neuer Thread";
  const words = clean.split(" ").slice(0, 8).join(" ");
  return words.length > 60 ? `${words.slice(0, 57)}…` : words;
}
