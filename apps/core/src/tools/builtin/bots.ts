import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { inbox, jobs, threads } from "@bibu/db";
import { db } from "../../db";
import { defineTool } from "../types";
import { dmFor, getBot, listBots, matchBot } from "../../services/bots";
import { addMessage } from "../../agent/threads";
import { activeJob, createJob } from "../../agent/jobs";

// Bots work as a team: one Bot can hand a task to another (it lands in that Bot's private chat and
// the answer comes back), and see what the others are doing.

export const listBotsTool = defineTool({
  name: "list_bots",
  category: "core",
  description: "Zeigt alle Bots des Nutzers mit Rolle, Aufgabe und woran sie gerade arbeiten.",
  schema: z.object({}),
  label: () => "Bots",
  async execute(_input, ctx) {
    const bots = await listBots(ctx.userId);
    const running = await db
      .select({ threadId: jobs.threadId, botId: jobs.botId, title: jobs.title, status: jobs.status })
      .from(jobs)
      .where(and(eq(jobs.userId, ctx.userId), inArray(jobs.status, ["queued", "running", "paused", "waiting"])))
      .orderBy(desc(jobs.createdAt));
    const chats = running.length ? await db.select({ id: threads.id, projectId: threads.projectId, title: threads.title }).from(threads).where(inArray(threads.id, [...new Set(running.map((r) => r.threadId))])) : [];
    const lines = bots
      .filter((b) => !b.hidden || b.id === ctx.botId)
      .map((b) => {
        const work = running.filter((r) => (r.botId ?? chats.find((c) => c.id === r.threadId)?.projectId) === b.id);
        const state = work.length ? work.map((w) => `${w.status === "running" ? "arbeitet an" : w.status === "waiting" ? "wartet auf Freigabe bei" : "pausiert bei"} „${w.title}“`).join("; ") : "frei";
        return `- ${b.name}${b.id === ctx.botId ? " (du)" : ""}${b.primary ? " [Haupt-Bot]" : ""}${b.label ? `, ${b.label}` : ""}: ${state}${b.instructions.trim() ? `\n  Aufgabe: ${b.instructions.trim().replace(/\s+/g, " ").slice(0, 240)}` : ""}`;
      });
    return { output: lines.join("\n"), summary: `${bots.length} Bots` };
  },
});

export const messageBotTool = defineTool({
  name: "message_bot",
  category: "core",
  description:
    "Schickt einem anderen Bot des Nutzers eine Aufgabe oder Frage. Sie landet in seinem privaten Chat, er arbeitet sie mit seinen eigenen Werkzeugen und seinem Ordner ab, und seine Antwort kommt hier als Nachricht zurück. Beschreib die Aufgabe vollständig, er kennt diesen Chat nicht.",
  schema: z.object({ bot: z.string().min(1).describe("Name des Bots"), text: z.string().min(3).max(20_000) }),
  label: (i) => `an ${i.bot}`,
  async execute(input, ctx) {
    const bots = await listBots(ctx.userId);
    const target = matchBot(bots, input.bot.replace(/^@/, ""));
    if (!target) return { output: `Keinen Bot „${input.bot}“ gefunden. Es gibt: ${bots.map((b) => b.name).join(", ")}.`, isError: true };
    if (target.id === ctx.botId) return { output: "Das bist du selbst.", isError: true };
    const from = ctx.botId ? await getBot(ctx.userId, ctx.botId) : null;
    const dm = await dmFor(ctx.userId, target);
    const running = await activeJob(dm.id);
    const parts = [{ type: "text" as const, text: input.text }];
    if (running) {
      const m = await addMessage({ userId: ctx.userId, threadId: dm.id, jobId: running.id, role: "user", kind: "bot", botId: from?.id ?? null, parts });
      await db.insert(inbox).values({ userId: ctx.userId, threadId: dm.id, jobId: running.id, messageId: m.id, text: input.text });
      return {
        output: `${target.name} arbeitet gerade an etwas anderem. Die Nachricht liegt in seinem Chat und wird am nächsten Prüfpunkt gelesen. Eine Antwort kommt nicht automatisch zurück, frag später nach.`,
        summary: `an ${target.name}, wartet`,
      };
    }
    await addMessage({ userId: ctx.userId, threadId: dm.id, role: "user", kind: "bot", botId: from?.id ?? null, parts });
    await createJob({
      userId: ctx.userId,
      threadId: dm.id,
      kind: "chat",
      title: `Auftrag von ${from?.name ?? "einem Bot"}`,
      botId: target.id,
      replyTo: from ? `${ctx.threadId}:${from.id}` : null,
    });
    return { output: `${target.name} hat die Aufgabe bekommen und arbeitet daran. Die Antwort kommt hier als Nachricht an, sobald er fertig ist. Du musst nicht warten.`, summary: `an ${target.name}` };
  },
});
