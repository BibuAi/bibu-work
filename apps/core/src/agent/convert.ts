import type { LanguageModelV4Message, LanguageModelV4Prompt } from "@ai-sdk/provider";
import { and, eq, inArray } from "drizzle-orm";
import { files, type messages } from "@bibu/db";
import type { MessagePart, ProviderId } from "@bibu/shared";
import { db } from "../db";
import { isTextType } from "../services/files";
import { storeForRoot } from "../services/store";
import { sinceSummary, summaryText } from "./compact";

/** Whose eyes the history is seen through: the Bot that answers now, and the names of the others. */
export type PromptView = { botId: string; names: Map<string, string> };

type Row = typeof messages.$inferSelect;

const IMAGE_MAX = 5 * 1024 * 1024;
const PDF_MAX = 20 * 1024 * 1024;
const INLINE_TEXT_MAX = 60_000;

const providerMetaKey: Record<ProviderId, string> = { anthropic: "anthropic", chatgpt: "chatgpt", openai: "openai-compatible" };

export async function toModelPrompt(system: string, allRows: Row[], userId: string, provider: ProviderId, excludeIds: Set<string>, view?: PromptView): Promise<LanguageModelV4Prompt> {
  const prompt: LanguageModelV4Prompt = [{ role: "system", content: system }];
  const rows = sinceSummary(allRows);
  const screenParts = rows.flatMap((r) => r.parts.filter((p): p is Extract<MessagePart, { type: "tool-call" }> => p.type === "tool-call" && p.toolName === "screen" && Boolean(p.fileIds?.length)));
  const latestScreen = screenParts[screenParts.length - 1];
  const latestScreenFile = latestScreen?.fileIds?.[latestScreen.fileIds.length - 1] ?? null;
  const fileIds = [
    ...rows.flatMap((r) => (r.role === "user" ? r.parts.filter((p): p is Extract<MessagePart, { type: "file" }> => p.type === "file").map((p) => p.fileId) : [])),
    ...(latestScreenFile ? [latestScreenFile] : []),
  ];
  const fileRows = fileIds.length ? await db.select().from(files).where(and(eq(files.userId, userId), inArray(files.id, fileIds))) : [];
  const fileMap = new Map(fileRows.map((f) => [f.id, f]));
  const metaKey = providerMetaKey[provider];

  for (const row of rows) {
    if (row.kind === "reception" || row.kind === "notice" || excludeIds.has(row.id)) continue;
    if (row.kind === "summary") {
      prompt.push({ role: "user", content: [{ type: "text", text: `[Zusammenfassung des bisherigen Verlaufs. Ältere Nachrichten sind nur noch hier enthalten.]\n${summaryText(row)}` }] });
      continue;
    }
    // The Bot's own chat messages are already in the history as its send_message calls; only how
    // the user reacted to them is new.
    if (row.kind === "say" && view && (!row.botId || row.botId === view.botId)) {
      const fromUser = (row.reactions ?? []).filter((r) => r.by === "user").map((r) => r.emoji);
      const said = row.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();
      if (fromUser.length) prompt.push({ role: "user", content: [{ type: "text", text: `[Der Nutzer hat auf deine Nachricht „${said.slice(0, 120)}“ mit ${fromUser.join(" ")} reagiert]` }] });
      continue;
    }
    // Other Bots: only what they said in the chat reaches this Bot, never their internal work.
    if (row.role === "assistant" && view && row.botId && row.botId !== view.botId && row.kind !== "say") continue;
    if (row.role === "assistant" && view && row.botId && row.botId !== view.botId) {
      const name = view.names.get(row.botId) ?? "ein anderer Bot";
      const said = row.parts
        .map((p) => (p.type === "text" ? p.text.trim() : p.type === "tool-call" ? `(nutzt ${p.toolName}${p.summary ? `: ${p.summary}` : ""})` : p.type === "html" ? `(zeigt „${p.title}“)` : ""))
        .filter(Boolean)
        .join("\n");
      if (said) prompt.push({ role: "user", content: [{ type: "text", text: `[${name} schreibt im Chat]\n${said}` }] });
      continue;
    }
    if (row.role === "user") {
      const content: Extract<LanguageModelV4Message, { role: "user" }>["content"] = [];
      for (const p of row.parts) {
        if (p.type === "text" && p.text.trim()) {
          const from = row.kind === "bot" ? `[Nachricht von ${(row.botId && view?.names.get(row.botId)) || "einem anderen Bot"}] ` : "";
          content.push({ type: "text", text: row.kind === "steering" ? `[Neue Nachricht während der Arbeit] ${p.text}` : `${from}${p.text}` });
        } else if (p.type === "file") {
          const f = fileMap.get(p.fileId);
          if (!f) continue;
          const note = `[Angehängte Datei: ${f.name}, im Projektordner unter ${f.path}, ${f.size} Bytes]`;
          try {
            if (f.mediaType.startsWith("image/") && f.mediaType !== "image/svg+xml" && f.size <= IMAGE_MAX) {
              content.push({ type: "text", text: note });
              content.push({ type: "file", mediaType: f.mediaType, filename: f.name, data: { type: "data", data: await (await storeForRoot(userId, f.root)).read(f.path) } });
            } else if (f.mediaType === "application/pdf" && provider !== "openai" && f.size <= PDF_MAX) {
              content.push({ type: "text", text: note });
              content.push({ type: "file", mediaType: f.mediaType, filename: f.name, data: { type: "data", data: await (await storeForRoot(userId, f.root)).read(f.path) } });
            } else if (isTextType(f.mediaType) && f.size <= INLINE_TEXT_MAX) {
              const text = (await (await storeForRoot(userId, f.root)).read(f.path)).toString("utf8");
              content.push({ type: "text", text: `${note}\n\`\`\`\n${text}\n\`\`\`` });
            } else {
              content.push({ type: "text", text: note });
            }
          } catch {
            content.push({ type: "text", text: `${note} (nicht lesbar)` });
          }
        }
      }
      if (content.length) prompt.push({ role: "user", content });
      continue;
    }
    const assistant: Extract<LanguageModelV4Message, { role: "assistant" }>["content"] = [];
    const results: Extract<LanguageModelV4Message, { role: "tool" }>["content"] = [];
    for (const p of row.parts) {
      if (p.type === "text" && p.text) assistant.push({ type: "text", text: p.text });
      else if (p.type === "reasoning" && p.providerMetadata && p.providerMetadata[metaKey]) {
        assistant.push({ type: "reasoning", text: p.text, providerOptions: p.providerMetadata as never });
      } else if (p.type === "tool-call") {
        assistant.push({ type: "tool-call", toolCallId: p.toolCallId, toolName: p.toolName, input: p.input, providerOptions: p.providerMetadata as never });
        const value = p.status === "running" ? "Abgebrochen, bevor das Werkzeug fertig wurde." : (p.output ?? "");
        results.push({ type: "tool-result", toolCallId: p.toolCallId, toolName: p.toolName, output: p.isError || p.status !== "done" ? { type: "error-text", value } : { type: "text", value } });
      }
    }
    if (assistant.length) prompt.push({ role: "assistant", content: assistant });
    if (results.length) prompt.push({ role: "tool", content: results });
    const shot = latestScreen && latestScreenFile && row.parts.includes(latestScreen) ? fileMap.get(latestScreenFile) : undefined;
    if (shot && shot.size <= IMAGE_MAX) {
      const data = await (await storeForRoot(userId, shot.root)).read(shot.path).catch(() => null);
      if (data) prompt.push({ role: "user", content: [{ type: "text", text: "[Aktueller Bildschirm nach dem letzten screen Aufruf]" }, { type: "file", mediaType: "image/jpeg", filename: shot.name, data: { type: "data", data } }] });
    }
  }
  return prompt;
}
