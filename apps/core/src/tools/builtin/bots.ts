import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { inbox, jobs, projects, threads } from "@bibu/db";
import { bus } from "../../bus";
import { threadDTO } from "../../services/dto";
import { db } from "../../db";
import { defineTool, type ToolContext } from "../types";
import { createChat, dmFor, getBot, listBots, matchBot, setPreview } from "../../services/bots";
import { notify } from "../../services/notify";
import { addMessage } from "../../agent/threads";
import { activeJobFor, createJob, startBotTurn } from "../../agent/jobs";

// Bots work as a team: they write to the chats they are in (send_message is the only way to say
// something), start chats with other Bots, create and change Bots, and hand parts of a task to
// subagents that run in parallel in the same VM.

const COLORS = ["ink", "blue", "lila", "mint", "coral", "sun"] as const;
const EYES = ["square", "round", "happy", "wide", "sleepy"] as const;
const SHAPES = ["ball", "cube", "capsule", "blob", "egg"] as const;
const ACCESSORIES = ["none", "antenna", "cap", "crown", "headphones", "sprout", "bow"] as const;
const LOOK_HELP = "Farben: ink (schwarz), blue, lila, mint, coral, sun (gelb). Augen: square (eckig), round (rund), happy (oval), wide (breit), sleepy (müde). Form: ball (Kugel), cube (Würfel), capsule (Kapsel), blob (Klecks), egg (Ei). Zubehör: none, antenna (Antenne), cap (Kappe), crown (Krone), headphones (Kopfhörer), sprout (Spross), bow (Schleife).";

function changed(userId: string) {
  bus.user(userId, { type: "projects.changed" });
  bus.user(userId, { type: "bots.changed" });
}

/** The chat a Bot names: its id or title, among the chats the Bot is in. */
async function chatFor(ctx: ToolContext, name: string | undefined) {
  if (!name) {
    const [t] = await db.select().from(threads).where(eq(threads.id, ctx.threadId));
    return t ?? null;
  }
  const rows = await db.select().from(threads).where(eq(threads.userId, ctx.userId));
  const mine = rows.filter((t) => ctx.botId && t.botIds.includes(ctx.botId) && t.kind !== "sub");
  const n = name.trim().toLowerCase().replace(/^#/, "");
  return mine.find((t) => t.id === name) ?? mine.find((t) => t.title.toLowerCase() === n) ?? null;
}

export const listBotsTool = defineTool({
  name: "list_bots",
  category: "core",
  description: "Zeigt alle Bots des Nutzers mit Rolle, Aufgabe und woran sie gerade arbeiten, und die Chats, in denen du bist.",
  schema: z.object({}),
  label: () => "Bots",
  async execute(_input, ctx) {
    const bots = await listBots(ctx.userId);
    const running = await db
      .select({ threadId: jobs.threadId, botId: jobs.botId, title: jobs.title, status: jobs.status })
      .from(jobs)
      .where(and(eq(jobs.userId, ctx.userId), inArray(jobs.status, ["queued", "running", "paused", "waiting"])))
      .orderBy(desc(jobs.createdAt));
    const lines = bots.map((b) => {
      const work = running.filter((r) => r.botId === b.id);
      const state = work.length ? work.map((w) => `${w.status === "running" ? "arbeitet an" : w.status === "waiting" ? "wartet auf Freigabe bei" : "pausiert bei"} „${w.title}“`).join("; ") : "frei";
      return `- ${b.name}${b.id === ctx.botId ? " (du)" : ""}${b.label ? `, ${b.label}` : ""}: ${state}${b.instructions.trim() ? `\n  Aufgabe: ${b.instructions.trim().replace(/\s+/g, " ").slice(0, 240)}` : ""}`;
    });
    const rows = await db.select().from(threads).where(eq(threads.userId, ctx.userId));
    const chats = rows.filter((t) => ctx.botId && t.botIds.includes(ctx.botId) && t.kind === "chat");
    const names = new Map(bots.map((b) => [b.id, b.name]));
    if (chats.length) lines.push("", "Deine Chats:", ...chats.map((t) => `- ${t.title} (mit ${t.botIds.map((id) => names.get(id) ?? "?").join(", ")})`));
    return { output: lines.join("\n"), summary: `${bots.length} Bots` };
  },
});

export const sendMessageTool = defineTool({
  name: "send_message",
  category: "core",
  description:
    "Schickt eine Nachricht in den Chat. Das ist der einzige Weg, etwas zu sagen: Text außerhalb dieses Werkzeugs sieht niemand. Kurz halten wie in einem Messenger, lieber mehrere kurze Nachrichten. Markdown, Formeln, chart und mermaid Codeblöcke werden gezeichnet. Mit chat schreibst du in einen anderen Chat, in dem du Mitglied bist (Titel oder ID).",
  schema: z.object({
    text: z.string().trim().min(1).max(8000),
    chat: z.string().optional().describe("Anderer Chat, in dem du bist; leer = dieser Chat"),
  }),
  label: (i) => i.text.slice(0, 60),
  async execute(input, ctx) {
    const chat = await chatFor(ctx, input.chat);
    if (!chat) return { output: `Keinen Chat „${input.chat}“ gefunden, in dem du bist. Mit list_bots siehst du deine Chats.`, isError: true };
    if (chat.kind === "sub") return { output: "Als Subagent schreibst du keine Nachrichten. Gib dein Ergebnis am Ende als normalen Text.", isError: true };
    const same = chat.id === ctx.threadId;
    const said = await addMessage({ userId: ctx.userId, threadId: chat.id, jobId: same ? ctx.jobId : null, botId: ctx.botId, role: "assistant", kind: "say", parts: [{ type: "text", text: input.text }] });
    const bot = ctx.botId ? await getBot(ctx.userId, ctx.botId) : null;
    await setPreview(ctx.userId, chat.id, `${bot?.name ?? "Bot"}: ${input.text}`);
    // Bots named with @Name in that chat read it right away.
    const { wakeMentioned } = await import("../../agent/turns");
    const woke = await wakeMentioned(ctx.userId, chat.id, ctx.botId, said.id, input.text);
    void woke;
    return { output: same ? "Gesendet." : `Gesendet in „${chat.title}“.`, summary: input.text.slice(0, 80) };
  },
});

export const messageBotTool = defineTool({
  name: "message_bot",
  category: "core",
  description:
    "Schreibt einem anderen Bot direkt, in seinen privaten Chat (der Nutzer sieht dort mit, was ihr euch schreibt). Er arbeitet die Nachricht mit seinen Werkzeugen ab, seine Antwort kommt hier bei dir an. Beschreib Aufgaben vollständig, er kennt diesen Chat nicht.",
  schema: z.object({ bot: z.string().min(1).describe("Name des Bots"), text: z.string().trim().min(2).max(20_000) }),
  label: (i) => `an ${i.bot}`,
  async execute(input, ctx) {
    const all = await listBots(ctx.userId);
    const target = matchBot(all, input.bot.replace(/^@/, ""));
    if (!target) return { output: `Keinen Bot „${input.bot}“ gefunden. Es gibt: ${all.map((b) => b.name).join(", ")}.`, isError: true };
    if (target.id === ctx.botId) return { output: "Das bist du selbst.", isError: true };
    const from = ctx.botId ? await getBot(ctx.userId, ctx.botId) : null;
    const dm = await dmFor(ctx.userId, target);
    const m = await addMessage({ userId: ctx.userId, threadId: dm.id, role: "user", kind: "bot", botId: from?.id ?? null, parts: [{ type: "text", text: input.text }] });
    await setPreview(ctx.userId, dm.id, `${from?.name ?? "Bot"}: ${input.text}`);
    // Visible where the asking Bot is, too.
    await addMessage({
      userId: ctx.userId,
      threadId: ctx.threadId,
      jobId: ctx.jobId,
      role: "assistant",
      kind: "notice",
      parts: [{ type: "notice", kind: "botmsg", text: input.text, threadId: dm.id, from: from?.id, to: target.id }],
    });
    const running = await activeJobFor(dm.id, target.id);
    if (running) {
      await db.insert(inbox).values({ userId: ctx.userId, threadId: dm.id, jobId: running.id, messageId: m.id, text: input.text });
      return { output: `${target.name} arbeitet gerade; er liest die Nachricht am nächsten Prüfpunkt. Eine Antwort kommt nicht automatisch zurück.`, summary: `an ${target.name}` };
    }
    await createJob({ userId: ctx.userId, threadId: dm.id, kind: "chat", title: `Nachricht von ${from?.name ?? "einem Bot"}`, botId: target.id, replyTo: from ? `${ctx.threadId}:${from.id}` : null });
    return { output: `Gesendet. ${target.name} antwortet hier, sobald er fertig ist; du musst nicht warten.`, summary: `an ${target.name}` };
  },
});

export const createChatTool = defineTool({
  name: "create_chat",
  category: "core",
  description:
    "Legt einen neuen Chat an: zu einem Thema und optional mit anderen Bots. Du bist automatisch dabei. message ist deine erste Nachricht dort. Die anderen Bots lesen sie und antworten, wenn sie etwas beitragen können. So arbeitest du mit anderen Bots zusammen.",
  schema: z.object({
    title: z.string().trim().min(2).max(120).describe("Kurzes Thema, zum Beispiel Sommerurlaub 2027"),
    topic: z.string().trim().max(500).default("").describe("Ein Satz, worum es geht"),
    bots: z.array(z.string()).max(8).default([]).describe("Namen der Bots, die dazukommen"),
    message: z.string().trim().min(1).max(8000),
  }),
  label: (i) => i.title,
  async execute(input, ctx) {
    const self = ctx.botId ? await getBot(ctx.userId, ctx.botId) : null;
    if (!self) return { output: "Kein Bot gefunden.", isError: true };
    const all = await listBots(ctx.userId);
    const missing = input.bots.filter((n) => !matchBot(all, n.replace(/^@/, "")));
    if (missing.length) return { output: `Diese Bots gibt es nicht: ${missing.join(", ")}. Leg sie mit create_bot an oder prüf die Namen mit list_bots.`, isError: true };
    const extra = input.bots.map((n) => matchBot(all, n.replace(/^@/, ""))).filter((b): b is NonNullable<typeof b> => Boolean(b) && b?.id !== self.id);
    const t = await createChat({ userId: ctx.userId, bot: self, kind: "chat", title: input.title, topic: input.topic, createdByBot: self.id, extraBotIds: extra.map((b) => b.id) });
    await addMessage({ userId: ctx.userId, threadId: t.id, botId: self.id, role: "assistant", kind: "say", parts: [{ type: "text", text: input.message }] });
    await setPreview(ctx.userId, t.id, `${self.name}: ${input.message}`);
    // All Bots of the new chat read the first message at once.
    for (const b of extra) await startBotTurn(ctx.userId, t.id, b.id, input.title);
    await addMessage({
      userId: ctx.userId,
      threadId: ctx.threadId,
      jobId: ctx.jobId,
      role: "assistant",
      kind: "notice",
      parts: [{ type: "notice", kind: "thread", text: input.title, threadId: t.id }],
    });
    void notify({ userId: ctx.userId, kind: "update", title: `Neuer Chat von ${self.name}`, body: input.title, threadId: t.id, jobId: null });
    return { output: `Chat „${input.title}“ angelegt${extra.length ? ` mit ${extra.map((b) => b.name).join(", ")}` : ""}. Schreib dort mit send_message und chat „${input.title}“.`, summary: input.title };
  },
});

export const createBotTool = defineTool({
  name: "create_bot",
  category: "core",
  description:
    "Legt einen neuen Bot an: mit Name, Rolle, Aufgabe und Regeln (seine dauerhaften Anweisungen) und Aussehen (Farbe, Augen, Form, Zubehör). Gib jedem Bot ein Aussehen, das zu seiner Rolle passt. Er bekommt eine eigene VM und einen privaten Chat mit dem Nutzer. Nutze es, wenn eine Aufgabe dauerhaft einen eigenen Zuständigen braucht und der Nutzer das möchte. " + LOOK_HELP,
  schema: z.object({
    name: z.string().trim().min(1).max(120),
    label: z.string().trim().max(60).default(""),
    instructions: z.string().max(20_000).default(""),
    color: z.enum(COLORS).default("blue"),
    eyes: z.enum(EYES).default("square"),
    shape: z.enum(SHAPES).default("ball"),
    accessory: z.enum(ACCESSORIES).default("none"),
  }),
  label: (i) => i.name,
  async execute(input, ctx) {
    const all = await listBots(ctx.userId);
    if (matchBot(all, input.name)) return { output: `Es gibt schon einen Bot „${input.name}“.`, isError: true };
    const [b] = await db
      .insert(projects)
      .values({ userId: ctx.userId, name: input.name, label: input.label, instructions: input.instructions, color: input.color, eyes: input.eyes, shape: input.shape, accessory: input.accessory })
      .returning();
    if (!b) return { output: "Anlegen fehlgeschlagen.", isError: true };
    changed(ctx.userId);
    return { output: `Bot „${b.name}“ angelegt. Mit create_chat holst du ihn in einen Chat.`, summary: b.name };
  },
});

export const updateBotTool = defineTool({
  name: "update_bot",
  category: "core",
  description:
    "Ändert das Profil eines Bots, ohne bot deins: Name, Rolle (kurze Beschreibung), Aufgabe und Regeln (dauerhafte Anweisungen, ersetzt die bisherigen vollständig), Farbe oder Aussehen. " + LOOK_HELP,
  schema: z.object({
    bot: z.string().optional().describe("Name eines anderen Bots"),
    name: z.string().trim().min(1).max(120).optional(),
    label: z.string().trim().max(60).optional(),
    instructions: z.string().max(20_000).optional(),
    color: z.enum(COLORS).optional(),
    eyes: z.enum(EYES).optional(),
    shape: z.enum(SHAPES).optional(),
    accessory: z.enum(ACCESSORIES).optional(),
  }),
  label: (i) => [i.bot, i.name && `Name ${i.name}`, i.label !== undefined && "Rolle", i.instructions !== undefined && "Aufgabe", i.color && "Farbe", i.eyes && "Augen"].filter(Boolean).join(", ") || "Profil",
  async execute(input, ctx) {
    const target = input.bot ? matchBot(await listBots(ctx.userId), input.bot.replace(/^@/, "")) : ctx.botId ? await getBot(ctx.userId, ctx.botId) : null;
    if (!target) return { output: `Keinen Bot „${input.bot ?? ""}“ gefunden.`, isError: true };
    const patch: Partial<typeof projects.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.label !== undefined) patch.label = input.label;
    if (input.instructions !== undefined) patch.instructions = input.instructions;
    if (input.color !== undefined) patch.color = input.color;
    if (input.eyes !== undefined) patch.eyes = input.eyes;
    if (input.shape !== undefined) patch.shape = input.shape;
    if (input.accessory !== undefined) patch.accessory = input.accessory;
    if (!Object.keys(patch).length) return { output: "Nichts zu ändern angegeben.", isError: true };
    const [updated] = await db
      .update(projects)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(projects.id, target.id), eq(projects.userId, ctx.userId)))
      .returning();
    if (!updated) return { output: "Speichern fehlgeschlagen.", isError: true };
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
    changed(ctx.userId);
    const what = Object.keys(patch)
      .map((k) => ({ name: "Name", label: "Rolle", instructions: "Aufgabe", color: "Farbe", eyes: "Augen", shape: "Form", accessory: "Zubehör" })[k])
      .join(", ");
    return { output: `Gespeichert für ${updated.name}: ${what}.`, summary: `${updated.name}: ${what}` };
  },
});

export const deleteBotTool = defineTool({
  name: "delete_bot",
  category: "core",
  description: "Löscht einen anderen Bot mit seinem privaten Chat, seiner VM und seinem Memory. Braucht immer die Freigabe des Nutzers. Der Haupt-Bot lässt sich nicht löschen.",
  schema: z.object({ bot: z.string().min(1), reason: z.string().min(3).max(500) }),
  label: (i) => i.bot,
  classify: (i) => [{ rule: "bot.delete" as const, detail: i.bot }],
  async execute(input, ctx) {
    const target = matchBot(await listBots(ctx.userId), input.bot.replace(/^@/, ""));
    if (!target) return { output: `Keinen Bot „${input.bot}“ gefunden.`, isError: true };
    if (target.id === ctx.botId) return { output: "Du kannst dich nicht selbst löschen.", isError: true };
    const { deleteBot } = await import("../../services/bot-delete");
    await deleteBot(ctx.userId, target.id);
    return { output: `Bot „${target.name}“ gelöscht.`, summary: target.name };
  },
});

const SUB_MAX = 4;
const SUB_TIMEOUT_MS = 45 * 60_000;

async function subResult(jobId: string): Promise<string> {
  const { messages } = await import("@bibu/db");
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.jobId, jobId), eq(messages.role, "assistant")))
    .orderBy(desc(messages.createdAt))
    .limit(8);
  for (const r of rows) {
    const text = r.parts
      .map((p) => (p.type === "text" ? p.text : ""))
      .join("\n")
      .trim();
    if (text) return text;
  }
  return "(Kein Ergebnistext.)";
}

export const spawnSubagentsTool = defineTool({
  name: "spawn_subagents",
  category: "core",
  description: `Startet bis zu ${SUB_MAX} Subagents für Teilaufgaben, die parallel in deiner VM laufen (gleicher Ordner, gleiche Werkzeuge). Jeder bekommt nur seine Aufgabe, also beschreib sie vollständig. Du wartest, bis alle fertig sind, und bekommst ihre Ergebnisse. Der Nutzer sieht im Chat, dass du auf sie wartest, und kann ihren Verlauf öffnen.`,
  schema: z.object({
    tasks: z
      .array(z.object({ title: z.string().trim().min(2).max(80), prompt: z.string().trim().min(5).max(20_000) }))
      .min(1)
      .max(SUB_MAX),
  }),
  label: (i) => (i.tasks.length === 1 ? i.tasks[0]!.title : `${i.tasks.length} Subagents`),
  async execute(input, ctx) {
    const self = ctx.botId ? await getBot(ctx.userId, ctx.botId) : null;
    if (!self) return { output: "Kein Bot gefunden.", isError: true };
    const [parent] = await db.select().from(threads).where(eq(threads.id, ctx.threadId));
    if (parent?.kind === "sub") return { output: "Subagents können keine weiteren Subagents starten.", isError: true };
    const started: Array<{ title: string; threadId: string; jobId: string }> = [];
    for (const task of input.tasks) {
      const t = await createChat({ userId: ctx.userId, bot: self, kind: "sub", title: task.title, parentThreadId: ctx.threadId });
      await addMessage({ userId: ctx.userId, threadId: t.id, botId: self.id, role: "user", kind: "trigger", parts: [{ type: "text", text: task.prompt }] });
      const job = await createJob({ userId: ctx.userId, threadId: t.id, kind: "chat", title: task.title, botId: self.id });
      started.push({ title: task.title, threadId: t.id, jobId: job.id });
    }
    const until = Date.now() + SUB_TIMEOUT_MS;
    const done = new Map<string, string>();
    while (done.size < started.length) {
      if (ctx.signal.aborted) {
        const { cancelJob } = await import("../../agent/jobs");
        for (const s of started) if (!done.has(s.jobId)) await cancelJob(ctx.userId, s.jobId).catch(() => undefined);
        return { output: "Abgebrochen.", isError: true };
      }
      if (Date.now() > until) break;
      const rows = await db.select({ id: jobs.id, status: jobs.status, error: jobs.error }).from(jobs).where(inArray(jobs.id, started.map((s) => s.jobId)));
      for (const r of rows) {
        if (done.has(r.id)) continue;
        if (r.status === "done") done.set(r.id, await subResult(r.id));
        else if (r.status === "failed" || r.status === "cancelled") done.set(r.id, `Fehlgeschlagen: ${r.error ?? r.status}`);
        else if (r.status === "paused") done.set(r.id, `Pausiert: ${(await subResult(r.id)).slice(0, 2000)}`);
      }
      if (done.size < started.length) await new Promise((r) => setTimeout(r, 2000));
    }
    const out = started.map((s) => `## ${s.title}\n${done.get(s.jobId) ?? "Noch nicht fertig (Zeitlimit erreicht)."}`).join("\n\n");
    return { output: out, summary: `${done.size} von ${started.length} fertig` };
  },
});

export const reactTool = defineTool({
  name: "react",
  category: "core",
  description:
    "Reagiert mit einem Emoji auf eine Nachricht, wie in einem Messenger. Statt einer Nachricht wie „Okay“ oder „Danke“ reicht oft eine Reaktion. Ohne bot reagierst du auf die neueste Nachricht des Nutzers, mit bot auf die neueste Nachricht dieses Bots im Chat. Häufig: 👍 ❤️ 😂 😮 🙏 🎉 ✅ 👀.",
  schema: z.object({
    emoji: z.string().trim().min(1).max(16),
    bot: z.string().optional().describe("Name eines Bots, auf dessen neueste Nachricht du reagierst"),
  }),
  label: (i) => i.emoji,
  async execute(input, ctx) {
    const { messages } = await import("@bibu/db");
    const { toggleReaction } = await import("../../services/reactions");
    let target: { id: string } | undefined;
    if (input.bot) {
      const other = matchBot(await listBots(ctx.userId), input.bot.replace(/^@/, ""));
      if (!other) return { output: `Keinen Bot „${input.bot}“ gefunden.`, isError: true };
      [target] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.threadId, ctx.threadId), eq(messages.kind, "say"), eq(messages.botId, other.id)))
        .orderBy(desc(messages.createdAt))
        .limit(1);
    } else {
      [target] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.threadId, ctx.threadId), eq(messages.role, "user"), inArray(messages.kind, ["chat", "steering"])))
        .orderBy(desc(messages.createdAt))
        .limit(1);
    }
    if (!target || !ctx.botId) return { output: "Keine Nachricht gefunden, auf die du reagieren kannst.", isError: true };
    await toggleReaction({ userId: ctx.userId, threadId: ctx.threadId, messageId: target.id, emoji: input.emoji, by: ctx.botId, only: "add" });
    return { output: `Reagiert mit ${input.emoji}.`, summary: input.emoji };
  },
});
