import { and, eq } from "drizzle-orm";
import { messages } from "@bibu/db";
import type { Reaction } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { messageDTO } from "./dto";

/** Adds or removes a reaction (an emoji by the user or a Bot) on a message of a chat. */
export async function toggleReaction(opts: { userId: string; threadId: string; messageId: string; emoji: string; by: string; only?: "add" }): Promise<Reaction[] | null> {
  const [m] = await db.select().from(messages).where(and(eq(messages.id, opts.messageId), eq(messages.threadId, opts.threadId), eq(messages.userId, opts.userId)));
  if (!m) return null;
  const list = m.reactions ?? [];
  const has = list.some((r) => r.emoji === opts.emoji && r.by === opts.by);
  if (has && opts.only === "add") return list;
  // One reaction per person and message, like in messengers: a new one replaces the old one.
  const next = has ? list.filter((r) => !(r.emoji === opts.emoji && r.by === opts.by)) : [...list.filter((r) => r.by !== opts.by), { emoji: opts.emoji, by: opts.by }];
  const [u] = await db.update(messages).set({ reactions: next }).where(eq(messages.id, m.id)).returning();
  if (u) bus.thread(opts.threadId, { type: "message.updated", message: messageDTO(u) });
  return next;
}
