import { and, eq } from "drizzle-orm";
import { files, memories, projects, threads } from "@bibu/db";
import { projectWorkspace } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import { activeJob, cancelJob } from "../agent/jobs";
import { removeBotFromChats } from "./bots";
import { threadDTO } from "./dto";
import { storeForProject } from "./store";
import { stopBotBox } from "./workspace";

/** Deletes a Bot: its private chat and subagent runs, its VM, memory and (unless kept) its folder.
 *  Chats it was the home of move to the main Bot. */
export async function deleteBot(userId: string, botId: string, keepFiles = false): Promise<void> {
  const [p] = await db.select().from(projects).where(and(eq(projects.id, botId), eq(projects.userId, userId)));
  if (!p) throw new Error("Bot nicht gefunden");
  const others = (await db.select().from(projects).where(eq(projects.userId, userId)).orderBy(projects.createdAt)).filter((b) => b.id !== botId);
  if (!others.length) throw new Error("Der letzte Bot lässt sich nicht löschen.");
  const main = others[0]!;
  const affected = await db.select().from(threads).where(and(eq(threads.projectId, p.id), eq(threads.userId, userId)));
  for (const t of affected) {
    const j = await activeJob(t.id);
    if (j) await cancelJob(userId, j.id).catch(() => undefined);
    if (t.kind === "dm" || t.kind === "sub") {
      await db.delete(threads).where(eq(threads.id, t.id));
      bus.user(userId, { type: "thread.deleted", threadId: t.id });
      continue;
    }
    const ids = [main.id, ...t.botIds.filter((id) => id !== p.id && id !== main.id)];
    const [moved] = await db.update(threads).set({ projectId: main.id, botIds: ids, runnerId: null }).where(eq(threads.id, t.id)).returning();
    if (moved) bus.user(userId, { type: "thread.updated", thread: threadDTO(moved) });
  }
  await removeBotFromChats(userId, p.id);
  await stopBotBox(userId, p.id);
  await db.delete(memories).where(and(eq(memories.userId, userId), eq(memories.projectId, p.id)));
  await db.delete(files).where(and(eq(files.userId, userId), eq(files.projectId, p.id)));
  await db.delete(projects).where(eq(projects.id, p.id));
  if (!keepFiles && p.runnerId) {
    await storeForProject(userId, p.id, projectWorkspace(userId, p.id))
      .then((s) => s.removeAll())
      .catch((err: unknown) => log.warn({ err, projectId: p.id }, "Ordner des Bots konnte nicht entfernt werden"));
  }
  bus.user(userId, { type: "projects.changed" });
  bus.user(userId, { type: "bots.changed" });
}
