import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { projects, threads } from "@bibu/db";
import { db } from "../db";
import { bus } from "../bus";
import { projectDTO, threadDTO } from "./dto";

// Bots are stored as projects: a name, a job (instructions), a face and a folder. Every user has a
// main Bot ("Bibu"). Each Bot has one private chat (kind "dm"); chats from the Chats tab can hold
// several Bots, quick chats go away after a few days.

export type BotRow = typeof projects.$inferSelect;
type ThreadRow = typeof threads.$inferSelect;

/** There is no main Bot: all Bots are equal. Where a Bot is needed and none is named (a new
 *  account, an automation without a Bot), the oldest one is used; a first Bot is created if there
 *  is none at all. */
export async function ensureDefaultBot(userId: string): Promise<BotRow> {
  const [found] = await db.select().from(projects).where(eq(projects.userId, userId)).orderBy(asc(projects.createdAt)).limit(1);
  if (found) return found;
  const [created] = await db.insert(projects).values({ userId, name: "Bibu", label: "", color: "ink", eyes: "square" }).returning();
  if (!created) throw new Error("Bot konnte nicht angelegt werden");
  bus.user(userId, { type: "bots.changed" });
  return created;
}

export async function listBots(userId: string): Promise<BotRow[]> {
  await ensureDefaultBot(userId);
  return db.select().from(projects).where(eq(projects.userId, userId)).orderBy(asc(projects.createdAt));
}

export async function getBot(userId: string, botId: string): Promise<BotRow | null> {
  const [b] = await db.select().from(projects).where(and(eq(projects.id, botId), eq(projects.userId, userId)));
  return b ?? null;
}

export async function getBots(userId: string, ids: string[]): Promise<BotRow[]> {
  if (!ids.length) return [];
  const rows = await db.select().from(projects).where(and(eq(projects.userId, userId), inArray(projects.id, ids)));
  return ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is BotRow => Boolean(r));
}

/** Finds a Bot by name, as written after @ in a message. */
export function matchBot(bots: BotRow[], name: string): BotRow | null {
  const n = name.toLowerCase();
  return bots.find((b) => b.name.toLowerCase() === n) ?? bots.find((b) => b.name.toLowerCase().replace(/\s+/g, "") === n.replace(/\s+/g, "")) ?? null;
}

/** The Bots named with @Name in a text, in the order they appear. "@alle" means every Bot. */
export function mentionedBots(text: string, bots: BotRow[]): BotRow[] {
  const out: BotRow[] = [];
  const lower = text.toLowerCase();
  if (/(^|\s)@(alle|all|everyone)\b/i.test(text)) return [...bots];
  const hits: Array<{ at: number; bot: BotRow }> = [];
  for (const b of bots) {
    const at = lower.search(new RegExp(`(^|[^\\w])@${b.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`));
    if (at >= 0) hits.push({ at, bot: b });
  }
  for (const h of hits.sort((a, b) => a.at - b.at)) if (!out.includes(h.bot)) out.push(h.bot);
  return out;
}

export async function createChat(opts: {
  userId: string;
  bot: BotRow;
  kind: "dm" | "chat" | "sub";
  title?: string;
  topic?: string;
  /** The Bot that started the thread, when not the user. */
  createdByBot?: string | null;
  extraBotIds?: string[];
  permissionMode?: ThreadRow["permissionMode"];
  parentThreadId?: string | null;
  provider?: ThreadRow["provider"];
  model?: string | null;
}): Promise<ThreadRow> {
  const extra = opts.extraBotIds?.length ? (await getBots(opts.userId, opts.extraBotIds)).map((b) => b.id).filter((id) => id !== opts.bot.id) : [];
  const [t] = await db
    .insert(threads)
    .values({
      userId: opts.userId,
      projectId: opts.bot.id,
      kind: opts.kind,
      botIds: [opts.bot.id, ...extra],
      title: opts.title || (opts.kind === "dm" ? opts.bot.name : "Neuer Chat"),
      topic: opts.topic ?? "",
      createdByBot: opts.createdByBot ?? null,
      permissionMode: "full",
      parentThreadId: opts.parentThreadId ?? null,
      provider: opts.provider ?? opts.bot.provider ?? null,
      model: opts.model ?? opts.bot.model ?? null,
    })
    .returning();
  if (!t) throw new Error("Chat konnte nicht angelegt werden");
  bus.user(opts.userId, { type: "thread.updated", thread: threadDTO(t) });
  return t;
}

/** The private chat with a Bot, created the first time it is opened. */
export async function dmFor(userId: string, bot: BotRow): Promise<ThreadRow> {
  const [found] = await db
    .select()
    .from(threads)
    .where(and(eq(threads.userId, userId), eq(threads.projectId, bot.id), eq(threads.kind, "dm")))
    .orderBy(asc(threads.createdAt))
    .limit(1);
  return found ?? createChat({ userId, bot, kind: "dm" });
}

/** Sets the newest message of a chat for the chat list. */
export async function setPreview(userId: string, threadId: string, text: string): Promise<void> {
  const flat = text.replace(/\s+/g, " ").trim().slice(0, 140);
  if (!flat) return;
  const [t] = await db.update(threads).set({ preview: flat, lastActivityAt: new Date() }).where(eq(threads.id, threadId)).returning();
  if (t) bus.user(userId, { type: "thread.updated", thread: threadDTO(t) });
}

/** Removes a Bot from every chat it was added to. Chats it is the home Bot of are handled by the caller. */
export async function removeBotFromChats(userId: string, botId: string): Promise<void> {
  const rows = await db
    .select()
    .from(threads)
    .where(and(eq(threads.userId, userId), sql`${threads.botIds} @> ${JSON.stringify([botId])}::jsonb`));
  for (const t of rows) {
    if (t.projectId === botId) continue;
    const [u] = await db
      .update(threads)
      .set({ botIds: t.botIds.filter((id) => id !== botId), turnQueue: t.turnQueue.filter((id) => id !== botId) })
      .where(eq(threads.id, t.id))
      .returning();
    if (u) bus.user(userId, { type: "thread.updated", thread: threadDTO(u) });
  }
}

export const botDTO = projectDTO;
