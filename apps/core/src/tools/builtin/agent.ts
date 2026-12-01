import { z } from "zod";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { memories, threads } from "@bibu/db";
import { bus } from "../../bus";
import { threadDTO } from "../../services/dto";
import { db } from "../../db";
import { defineTool } from "../types";
import { createWakeup } from "../../automations/service";
import { PermissionMode, modeAllows } from "@bibu/shared";
import { assertScreenAllowed } from "../../services/screen";
import { saveSkill } from "../../services/skills";

export const rememberTool = defineTool({
  name: "remember",
  category: "core",
  description:
    "Speichert eine dauerhafte Notiz im Memory: über den Nutzer, seine Vorlieben oder dauerhafte Regeln für dich. Nur für Dinge, die in künftigen Chats hilfreich sind, nicht für Zwischenergebnisse. kind essential (Standard) steht immer in deinem Prompt, kind searchable nur über search_memories (für Details, die man selten braucht). Mit botOnly gilt die Notiz nur für dich, sonst für alle Bots. Prüf vorher, ob es schon einen passenden Eintrag gibt, und ändere ihn dann mit update_memory.",
  schema: z.object({ text: z.string().min(3).max(1000), kind: z.enum(["essential", "searchable"]).default("essential"), botOnly: z.boolean().default(false) }),
  label: (i) => i.text.slice(0, 60),
  async execute(input, ctx) {
    const [m] = await db
      .insert(memories)
      .values({ userId: ctx.userId, text: input.text, kind: input.kind, projectId: input.botOnly ? (ctx.botId ?? ctx.projectId) : null, source: "agent" })
      .returning();
    return { output: `Im Memory gespeichert [${m?.id.slice(0, 8)}].`, summary: input.kind === "searchable" ? "gespeichert (Suche)" : "gespeichert" };
  },
});

/** The notes a Bot may see: the user's global ones and its own. */
async function visibleMemories(userId: string, botId: string | null) {
  return db
    .select()
    .from(memories)
    .where(and(eq(memories.userId, userId), botId ? or(isNull(memories.projectId), eq(memories.projectId, botId)) : isNull(memories.projectId)));
}

async function findMemory(userId: string, botId: string | null, ref: string) {
  const key = ref.replace(/[\[\]\s]/g, "").toLowerCase();
  if (key.length < 4) return null;
  return (await visibleMemories(userId, botId)).find((m) => m.id.toLowerCase().startsWith(key)) ?? null;
}

export const searchMemoriesTool = defineTool({
  name: "search_memories",
  category: "core",
  description: "Durchsucht das Memory nach Stichworten, auch die Einträge, die nicht im Prompt stehen. Gibt die besten Treffer mit Kennung zurück.",
  schema: z.object({ query: z.string().min(2).max(200), limit: z.number().int().min(1).max(30).default(10) }),
  label: (i) => i.query,
  async execute(input, ctx) {
    const words = input.query
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2);
    const all = await visibleMemories(ctx.userId, ctx.botId ?? ctx.projectId);
    const scored = all
      .map((m) => {
        const t = m.text.toLowerCase();
        const score = words.reduce((n, w) => n + (t.includes(w) ? (t.split(w).length - 1) * w.length : 0), 0);
        return { m, score };
      })
      .filter((x) => x.score > 0 || !words.length)
      .sort((a, b) => b.score - a.score || b.m.updatedAt.getTime() - a.m.updatedAt.getTime())
      .slice(0, input.limit);
    if (!scored.length) return { output: "Nichts gefunden.", summary: "0 Treffer" };
    await db.update(memories).set({ usedAt: new Date() }).where(inArray(memories.id, scored.map((x) => x.m.id)));
    return {
      output: scored.map(({ m }) => `[${m.id.slice(0, 8)}] (${m.kind}${m.source === "user" ? ", vom Nutzer" : ""}) ${m.text}`).join("\n"),
      summary: `${scored.length} Treffer`,
    };
  },
});

export const updateMemoryTool = defineTool({
  name: "update_memory",
  category: "core",
  description: "Ändert einen eigenen Memory Eintrag (Kennung aus dem Prompt oder aus search_memories): neuer Text und optional die Art (essential oder searchable).",
  schema: z.object({ id: z.string().min(4).max(64), text: z.string().min(3).max(1000), kind: z.enum(["essential", "searchable"]).optional() }),
  label: (i) => i.text.slice(0, 60),
  async execute(input, ctx) {
    const m = await findMemory(ctx.userId, ctx.botId ?? ctx.projectId, input.id);
    if (!m) return { output: "Diesen Eintrag gibt es nicht.", isError: true };
    if (m.source === "user") return { output: "Diesen Eintrag hat der Nutzer geschrieben. Nur er kann ihn ändern.", isError: true };
    await db.update(memories).set({ text: input.text, kind: input.kind ?? m.kind, updatedAt: new Date() }).where(eq(memories.id, m.id));
    return { output: "Geändert.", summary: "geändert" };
  },
});

export const forgetMemoryTool = defineTool({
  name: "forget_memory",
  category: "core",
  description: "Löscht einen eigenen Memory Eintrag, der falsch oder überholt ist (Kennung aus dem Prompt oder aus search_memories).",
  schema: z.object({ id: z.string().min(4).max(64), reason: z.string().max(300).optional() }),
  label: (i) => i.id,
  async execute(input, ctx) {
    const m = await findMemory(ctx.userId, ctx.botId ?? ctx.projectId, input.id);
    if (!m) return { output: "Diesen Eintrag gibt es nicht.", isError: true };
    if (m.source === "user") return { output: "Diesen Eintrag hat der Nutzer geschrieben. Nur er kann ihn löschen.", isError: true };
    await db.delete(memories).where(eq(memories.id, m.id));
    return { output: "Vergessen.", summary: "vergessen" };
  },
});

export const createSkillTool = defineTool({
  name: "create_skill",
  category: "core",
  description:
    "Legt einen eigenen Skill an oder aktualisiert ihn: eine wiederverwendbare Anleitung (SKILL.md) für eine Aufgabe, die öfter vorkommt, zum Beispiel ein bewährter Ablauf. Danach steht er allen Bots mit use_skill zur Verfügung. Name in Kleinbuchstaben mit Bindestrichen, description sagt, wann man ihn nutzt.",
  schema: z.object({
    name: z.string().min(2).max(64),
    description: z.string().min(10).max(1024),
    instructions: z.string().min(20).max(60_000),
  }),
  label: (i) => i.name,
  async execute(input, ctx) {
    try {
      const row = await saveSkill(ctx.userId, { name: input.name, description: input.description, instructions: input.instructions, files: [] }, "custom", null);
      return { output: `Skill „${row.name}“ gespeichert. Er ist ab dem nächsten Zug mit use_skill verfügbar.`, summary: row.name };
    } catch (err) {
      return { output: err instanceof Error ? err.message : String(err), isError: true };
    }
  },
});

export const scheduleWakeupTool = defineTool({
  name: "schedule_wakeup",
  category: "core",
  description:
    "Weckt diesen Thread später wieder auf, zum Beispiel um etwas erneut zu prüfen. Gib entweder minutes (ab jetzt) oder at (ISO Zeitpunkt) an und eine Notiz, was dann zu tun ist.",
  schema: z.object({
    minutes: z.number().int().min(1).max(60 * 24 * 60).optional(),
    at: z.string().optional(),
    note: z.string().min(1).max(2000),
  }),
  label: (i) => (i.at ? i.at : `in ${i.minutes ?? 0} min`),
  async execute(input, ctx) {
    const when = input.at ? new Date(input.at) : new Date(Date.now() + (input.minutes ?? 60) * 60_000);
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) return { output: "Ungültiger Zeitpunkt.", isError: true };
    await createWakeup({ userId: ctx.userId, threadId: ctx.threadId, at: when, note: input.note, createdBy: "agent" });
    return { output: `Wake up geplant für ${when.toISOString()}.`, summary: when.toLocaleString("de-DE") };
  },
});


export const requestModeTool = defineTool({
  name: "request_mode",
  category: "core",
  description:
    "Schaltet in diesem Chat die Bildschirmsteuerung ein (mode screen): Maus und Tastatur auf einem Desktop in der Box. Alle anderen Werkzeuge hast du immer. Braucht eine Freigabe des Nutzers.",
  schema: z.object({ mode: PermissionMode, reason: z.string().min(3).max(500) }),
  label: (i) => i.mode,
  classify: (i, ctx) => (!modeAllows(ctx.mode, i.mode) ? [{ rule: "mode.escalate" as const, detail: `${ctx.mode} → ${i.mode}` }] : []),
  async execute(input, ctx) {
    if (input.mode === "screen") await assertScreenAllowed(ctx.userId);
    const [t] = await db.update(threads).set({ permissionMode: input.mode, updatedAt: new Date() }).where(eq(threads.id, ctx.threadId)).returning();
    if (t) {
      ctx.emit({ type: "thread.updated", thread: threadDTO(t) });
      bus.user(ctx.userId, { type: "thread.updated", thread: threadDTO(t) });
    }
    return { output: `Permission Mode ist jetzt ${input.mode}. Die passenden Werkzeuge stehen ab dem nächsten Schritt bereit.`, summary: input.mode };
  },
});
