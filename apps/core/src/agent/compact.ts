import type { LanguageModelV4 } from "@ai-sdk/provider";
import { messages } from "@bibu/db";
import type { MessagePart } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import { messageDTO } from "../services/dto";
import { runModelStep, type StepUsage } from "./step";

// Long chats (above all the private chat with a Bot, which never ends) are summarized: everything
// before the last few turns becomes one summary message, and the model only sees the summary and
// what came after it. The messages stay in the chat for the user.

type Row = typeof messages.$inferSelect;

/** About 90k tokens of history since the last summary. */
const LIMIT_CHARS = 360_000;
/** The newest messages stay as they are. */
const KEEP = 14;
const TRANSCRIPT_MAX = 240_000;

const SKIP = new Set(["reception", "notice"]);

function rowSize(r: Row): number {
  if (SKIP.has(r.kind)) return 0;
  let n = 0;
  for (const p of r.parts) {
    if (p.type === "text" || p.type === "reasoning") n += p.text.length;
    else if (p.type === "tool-call") n += JSON.stringify(p.input ?? "").length + (p.output?.length ?? 0);
    else if (p.type === "html") n += p.html.length;
    else n += 200;
  }
  return n;
}

/** Rows the model sees: the last summary and everything after it. */
export function sinceSummary(rows: Row[]): Row[] {
  let at = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i]?.kind === "summary") {
      at = i;
      break;
    }
  }
  return at < 0 ? rows : rows.slice(at);
}

export function summaryText(r: Row): string {
  return r.parts
    .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

function transcript(rows: Row[], names: Map<string, string>, userName: string): string {
  const out: string[] = [];
  for (const r of rows) {
    if (SKIP.has(r.kind)) continue;
    if (r.kind === "summary") {
      out.push(`[Frühere Zusammenfassung]\n${summaryText(r)}`);
      continue;
    }
    const who = r.role === "user" ? (r.kind === "bot" && r.botId ? `Bot ${names.get(r.botId) ?? "?"}` : userName) : `Bot ${(r.botId && names.get(r.botId)) || "Assistent"}`;
    for (const p of r.parts) {
      if (p.type === "text" && p.text.trim()) out.push(`${who}: ${p.text.trim()}`);
      else if (p.type === "tool-call") out.push(`${who} nutzt ${p.toolName}${p.summary ? ` (${p.summary})` : ""}: ${(p.output ?? "").slice(0, 600)}`);
      else if (p.type === "file") out.push(`${who} hängt an: ${p.name}`);
      else if (p.type === "html") out.push(`${who} zeigt die Ansicht „${p.title}“`);
    }
  }
  let text = out.join("\n\n");
  if (text.length > TRANSCRIPT_MAX) text = `${text.slice(0, TRANSCRIPT_MAX * 0.3)}\n\n[… gekürzt …]\n\n${text.slice(-TRANSCRIPT_MAX * 0.7)}`;
  return text;
}

/** Summarizes the older part of the chat when it got too long. Returns the usage, or null when nothing was done. */
// Several Bots can work in one chat at once: only one of them summarizes at a time.
const compacting = new Set<string>();

export async function compactIfNeeded(opts: {
  userId: string;
  threadId: string;
  jobId: string;
  rows: Row[];
  model: LanguageModelV4;
  modelId: string;
  userName: string;
  botNames: Map<string, string>;
  signal: AbortSignal;
}): Promise<StepUsage | null> {
  const active = sinceSummary(opts.rows);
  const size = active.reduce((n, r) => n + rowSize(r), 0);
  if (size < LIMIT_CHARS || active.length < 6 || compacting.has(opts.threadId)) return null;
  compacting.add(opts.threadId);
  try {
    return await summarize(opts, active);
  } finally {
    compacting.delete(opts.threadId);
  }
}

async function summarize(
  opts: { userId: string; threadId: string; jobId: string; model: LanguageModelV4; modelId: string; userName: string; botNames: Map<string, string>; signal: AbortSignal },
  active: Row[],
): Promise<StepUsage | null> {

  // Keep the newest messages, but at most about a third of the limit, so the next summary is far
  // away. Cut before a user message, so a tool call never loses its result.
  let keepFrom = active.length;
  let kept = 0;
  while (keepFrom > 1 && active.length - keepFrom < KEEP) {
    const size = rowSize(active[keepFrom - 1]!);
    if (kept + size > LIMIT_CHARS / 3 && active.length - keepFrom >= 2) break;
    kept += size;
    keepFrom--;
  }
  let cut = -1;
  for (let i = keepFrom; i > 0; i--) {
    const r = active[i];
    if (r && r.role === "user" && r.kind !== "summary") {
      cut = i;
      break;
    }
  }
  if (cut <= 0) return null;
  const older = active.slice(0, cut);
  const first = active[cut];
  if (!first) return null;

  const step = await runModelStep({
    model: opts.model,
    prompt: [
      {
        role: "system",
        content: [
          "Du fasst den bisherigen Verlauf eines Chats für einen KI Agenten zusammen, damit er ohne den alten Verlauf weiterarbeiten kann.",
          "Behalte alles, was später wichtig ist: Ziele und Aufträge des Nutzers, Entscheidungen, Vorlieben, Ergebnisse, Dateien und Pfade, offene Punkte, Zusagen und wer (welcher Bot) was übernommen hat.",
          "Lass Smalltalk und Zwischenschritte weg. Schreib auf Deutsch, sachlich, in Stichpunkten unter kurzen Überschriften. Höchstens etwa 900 Wörter.",
        ].join("\n"),
      },
      { role: "user", content: [{ type: "text", text: transcript(older, opts.botNames, opts.userName) }] },
    ],
    tools: null,
    signal: opts.signal,
    maxOutputTokens: 3000,
    onText: () => undefined,
    onReasoning: () => undefined,
    onPartsChanged: () => undefined,
  });
  const text = step.parts
    .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .trim();
  if (step.error || !text) {
    log.warn({ threadId: opts.threadId, err: step.error }, "Zusammenfassung fehlgeschlagen");
    return step.usage;
  }
  const [m] = await db
    .insert(messages)
    .values({
      userId: opts.userId,
      threadId: opts.threadId,
      jobId: opts.jobId,
      role: "user",
      kind: "summary",
      parts: [{ type: "text", text }],
      model: opts.modelId,
      createdAt: new Date(first.createdAt.getTime() - 1),
    })
    .returning();
  if (m) bus.thread(opts.threadId, { type: "message.created", message: messageDTO(m) });
  return step.usage;
}
