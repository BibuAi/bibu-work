import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { inbox, jobs, projects, threads } from "@bibu/db";
import { bus } from "../../bus";
import { threadDTO } from "../../services/dto";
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

const COLORS = ["ink", "blue", "lila", "mint", "coral", "sun"] as const;
const EYES = ["square", "round", "happy", "wide", "sleepy"] as const;

export const updateBotTool = defineTool({
  name: "update_bot",
  category: "core",
  description:
    "Ändert dein eigenes Profil: Name, Rolle (kurze Beschreibung), Aufgabe und Regeln (deine dauerhaften Anweisungen), Farbe oder Augenform. Nutze es, wenn der Nutzer das möchte oder deine Aufgabe sich dauerhaft ändert. Aufgabe ersetzt die bisherigen Anweisungen vollständig, übernimm also, was bleiben soll. Der Haupt-Bot kann mit bot auch einen anderen Bot ändern. Farben: ink (schwarz), blue, lila, mint, coral, sun (gelb). Augen: square (eckig), round (rund), happy (oval), wide (breit), sleepy (müde).",
  schema: z.object({
    bot: z.string().optional().describe("Name eines anderen Bots, nur für den Haupt-Bot"),
    name: z.string().trim().min(1).max(120).optional(),
    label: z.string().trim().max(60).optional(),
    instructions: z.string().max(20_000).optional(),
    color: z.enum(COLORS).optional(),
    eyes: z.enum(EYES).optional(),
  }),
  label: (i) => [i.name && `Name ${i.name}`, i.label !== undefined && "Rolle", i.instructions !== undefined && "Aufgabe", i.color && "Farbe", i.eyes && "Augen"].filter(Boolean).join(", ") || "Profil",
  async execute(input, ctx) {
    const self = ctx.botId ? await getBot(ctx.userId, ctx.botId) : null;
    let target = self;
    if (input.bot) {
      const other = matchBot(await listBots(ctx.userId), input.bot.replace(/^@/, ""));
      if (!other) return { output: `Keinen Bot „${input.bot}“ gefunden.`, isError: true };
      if (other.id !== self?.id && !self?.primary) return { output: "Nur der Haupt-Bot kann andere Bots ändern. Schick dem Bot stattdessen eine Nachricht mit message_bot.", isError: true };
      target = other;
    }
    if (!target) return { output: "Kein Bot gefunden.", isError: true };
    const patch: Partial<typeof projects.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.label !== undefined) patch.label = input.label;
    if (input.instructions !== undefined) patch.instructions = input.instructions;
    if (input.color !== undefined) patch.color = input.color;
    if (input.eyes !== undefined) patch.eyes = input.eyes;
    if (!Object.keys(patch).length) return { output: "Nichts zu ändern angegeben.", isError: true };
    const [updated] = await db
      .update(projects)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(projects.id, target.id), eq(projects.userId, ctx.userId)))
      .returning();
    if (!updated) return { output: "Speichern fehlgeschlagen.", isError: true };
    // The private chat carries the Bot's name as its title.
    if (input.name && input.name !== target.name) {
      const renamed = await db
        .update(threads)
        .set({ title: input.name })
        .where(and(eq(threads.userId, ctx.userId), eq(threads.projectId, target.id), eq(threads.kind, "dm"), eq(threads.title, target.name)))
        .returning();
      for (const t of renamed) {
        bus.user(ctx.userId, { type: "thread.updated", thread: threadDTO(t) });
        bus.thread(t.id, { type: "thread.updated", thread: threadDTO(t) });
      }
    }
    bus.user(ctx.userId, { type: "projects.changed" });
    bus.user(ctx.userId, { type: "bots.changed" });
    const what = Object.keys(patch)
      .map((k) => ({ name: "Name", label: "Rolle", instructions: "Aufgabe", color: "Farbe", eyes: "Augen" })[k])
      .join(", ");
    return { output: `Gespeichert für ${updated.name}: ${what}. Gilt ab dem nächsten Schritt.`, summary: what };
  },
});
