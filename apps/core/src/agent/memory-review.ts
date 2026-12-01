import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { memories, messages, projects } from "@bibu/db";
import type { MessagePart } from "@bibu/shared";
import { db } from "../db";
import { log } from "../log";
import { resolveModel } from "../models/registry";
import { getUserSettings } from "../services/settings";
import { runModelStep } from "./step";

// The memory keeps itself up to date: every few turns a Bot looks back at its recent chats with
// the model and adds, corrects or removes its own notes. Notes the user wrote stay untouched.

/** A review after this many finished turns of a Bot. */
const EVERY = 12;
const reviewing = new Set<string>();

type Op = { op: "add"; text: string; kind?: "essential" | "searchable"; botOnly?: boolean } | { op: "update"; id: string; text: string; kind?: "essential" | "searchable" } | { op: "delete"; id: string };

/** Counts a finished turn and starts a review in the background when it is time. */
export async function countTurnForReview(userId: string, botId: string, threadId: string): Promise<void> {
  const [row] = await db
    .update(projects)
    .set({ reviewTurns: sql`${projects.reviewTurns} + 1` })
    .where(and(eq(projects.id, botId), eq(projects.userId, userId)))
    .returning({ n: projects.reviewTurns });
  if (!row || row.n < EVERY || reviewing.has(botId)) return;
  await db.update(projects).set({ reviewTurns: 0 }).where(eq(projects.id, botId));
  reviewing.add(botId);
  void reviewMemory(userId, botId, threadId)
    .catch((err) => log.warn({ err, botId }, "Memory Review fehlgeschlagen"))
    .finally(() => reviewing.delete(botId));
}

function textOf(parts: MessagePart[]): string {
  return parts
    .map((p) => (p.type === "text" ? p.text : p.type === "tool-call" && p.toolName === "send_message" ? String((p.input as { text?: string } | null)?.text ?? "") : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

export async function reviewMemory(userId: string, botId: string, threadId: string): Promise<number> {
  const settings = await getUserSettings(userId);
  if (!settings.memoryEnabled) return 0;
  const [bot] = await db.select().from(projects).where(and(eq(projects.id, botId), eq(projects.userId, userId)));
  if (!bot) return 0;
  // What happened recently in the chats of this Bot: the user's messages and what the Bot said.
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.userId, userId), or(eq(messages.botId, botId), and(eq(messages.threadId, threadId), eq(messages.role, "user")))))
    .orderBy(desc(messages.createdAt))
    .limit(80);
  const lines = rows
    .reverse()
    .filter((r) => r.kind === "chat" || r.kind === "say" || r.kind === "bot")
    .map((r) => {
      const t = textOf(r.parts);
      return t ? `${r.role === "user" ? "Nutzer" : bot.name}: ${t.slice(0, 1200)}` : "";
    })
    .filter(Boolean);
  if (lines.length < 4) return 0;
  const mems = await db
    .select()
    .from(memories)
    .where(and(eq(memories.userId, userId), or(isNull(memories.projectId), eq(memories.projectId, botId))));
  const resolved = await resolveModel(userId, `review:${botId}`, bot.provider ? { provider: bot.provider, model: bot.model } : {});
  const step = await runModelStep({
    model: resolved.model,
    prompt: [
      {
        role: "system",
        content: [
          `Du pflegst das Memory von ${bot.name}, einem Bot. Lies den Verlauf und entscheide, was sich der Bot dauerhaft merken sollte: Vorlieben, Fakten über den Nutzer und seine Familie, feste Regeln, wiederkehrende Aufgaben.`,
          "Nichts Vorübergehendes, keine Zwischenergebnisse, keine Geheimnisse wie Passwörter. Lieber wenige gute Einträge als viele.",
          "Einträge mit (Nutzer) darfst du nicht ändern oder löschen. Doppelte oder überholte eigene Einträge fasst du zusammen oder löschst sie.",
          "essential heißt: immer im Prompt (kurz, wichtig). searchable heißt: nur bei Bedarf über die Suche (Details).",
          'Antworte nur mit JSON: {"ops": [{"op": "add", "text": "…", "kind": "essential"|"searchable", "botOnly": true|false} | {"op": "update", "id": "…", "text": "…"} | {"op": "delete", "id": "…"}]}. Wenn nichts zu tun ist: {"ops": []}.',
        ].join("\n"),
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `Aktuelles Memory:\n${mems.map((m) => `[${m.id.slice(0, 8)}]${m.source === "user" ? " (Nutzer)" : ""} (${m.kind}) ${m.text}`).join("\n") || "(leer)"}\n\nVerlauf:\n${lines.join("\n").slice(-40_000)}`,
          },
        ],
      },
    ],
    tools: null,
    signal: AbortSignal.timeout(120_000),
    maxOutputTokens: 1500,
    onText: () => undefined,
    onReasoning: () => undefined,
    onPartsChanged: () => undefined,
  });
  const raw = step.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();
  const json = /\{[\s\S]*\}/.exec(raw)?.[0];
  if (!json) return 0;
  let ops: Op[] = [];
  try {
    ops = (JSON.parse(json) as { ops?: Op[] }).ops ?? [];
  } catch {
    return 0;
  }
  const byRef = (ref: string) => mems.find((m) => m.id.startsWith(ref.replace(/[[\]\s]/g, "")) && ref.replace(/[[\]\s]/g, "").length >= 4);
  let changed = 0;
  for (const op of ops.slice(0, 12)) {
    if (op.op === "add" && op.text?.trim().length >= 3) {
      await db.insert(memories).values({ userId, text: op.text.trim().slice(0, 1000), kind: op.kind === "searchable" ? "searchable" : "essential", projectId: op.botOnly ? botId : null, source: "agent" });
      changed++;
    } else if (op.op === "update") {
      const m = byRef(op.id);
      if (m && m.source === "agent" && op.text?.trim()) {
        await db.update(memories).set({ text: op.text.trim().slice(0, 1000), kind: op.kind ?? m.kind, updatedAt: new Date() }).where(eq(memories.id, m.id));
        changed++;
      }
    } else if (op.op === "delete") {
      const m = byRef(op.id);
      if (m && m.source === "agent") {
        await db.delete(memories).where(eq(memories.id, m.id));
        changed++;
      }
    }
  }
  if (changed) log.info({ botId, changed }, "Memory Review");
  return changed;
}
