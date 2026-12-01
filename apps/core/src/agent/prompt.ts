import { and, eq, isNull, or } from "drizzle-orm";
import { memories, type projects, type threads } from "@bibu/db";
import { permissionModeLabels, type PermissionMode } from "@bibu/shared";
import { db } from "../db";
import { getUserSettings } from "../services/settings";
import { enabledPlugins } from "../services/plugins";
import { enabledSkills } from "../services/skills";
import type { ToolDef } from "../tools/types";

export async function buildSystemPrompt(opts: {
  userId: string;
  userName: string;
  thread: typeof threads.$inferSelect;
  tools: Map<string, ToolDef>;
  /** The Bot that answers. */
  bot: typeof projects.$inferSelect;
  /** All Bots in this chat, including the one that answers. */
  members: Array<typeof projects.$inferSelect>;
  /** All Bots of the user, for the main Bot. */
  allBots: Array<typeof projects.$inferSelect>;
}): Promise<string> {
  const { thread, bot } = opts;
  const project = bot;
  const [settings, plugins, skillList] = await Promise.all([
    getUserSettings(opts.userId),
    enabledPlugins(opts.userId),
    opts.tools.has("use_skill") ? enabledSkills(opts.userId) : Promise.resolve([]),
  ]);
  const mems = settings.memoryEnabled
    ? await db
        .select()
        .from(memories)
        .where(and(eq(memories.userId, opts.userId), or(isNull(memories.projectId), eq(memories.projectId, bot.id))))
    : [];
  const mode = thread.permissionMode as PermissionMode;
  const now = new Date();
  const lines: string[] = [
    `Du bist ${bot.name}, ein Bot in BibuWork, einem selbst gehosteten Arbeitsagenten für eine Familie.${bot.label.trim() ? ` Deine Rolle: ${bot.label.trim()}.` : ""} Du erledigst Aufgaben selbstständig Schritt für Schritt mit den verfügbaren Werkzeugen und berichtest knapp und klar.`,
    `Du arbeitest für ${opts.userName}. Heute ist ${now.toLocaleDateString("de-DE", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}, ${now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr (Europe/Berlin).`,
    "Antworte in der Sprache des Nutzers, standardmäßig Deutsch. Nutze Markdown sparsam.",
    "",
    "Arbeitsweise:",
    "- Plane kurz, dann handle. Rufe Werkzeuge auf, statt nur zu beschreiben, was du tun würdest.",
    "- Zwischen Schritten liegen Prüfpunkte. Neue Nachrichten des Nutzers erscheinen dort, berücksichtige sie sofort.",
    "- Wenn ein Werkzeug mehrfach scheitert, ändere den Ansatz oder erkläre das Problem, statt es endlos zu wiederholen.",
    "- Ergebnisse, die der Nutzer behalten soll, legst du als Datei im Projektordner ab (write_file, export_docx, share_file).",
    "- Für interaktive Darstellungen nutze render_html.",
    "- Wenn du fertig bist, fasse das Ergebnis in wenigen Sätzen zusammen.",
    "",
    "Darstellung im Chat (wird direkt im Chat gezeichnet, ohne Werkzeug):",
    "- Formeln in LaTeX: inline mit \\( ... \\) oder $...$, abgesetzt mit \\[ ... \\] oder $$...$$. Auch für Reaktions- und Zerfallsgleichungen, zum Beispiel \\( ^{216}_{84}\\mathrm{Po} \\xrightarrow{\\alpha} ^{212}_{82}\\mathrm{Pb} \\).",
    "- Datendiagramme als Codeblock mit der Sprache chart und JSON: {\"type\": \"line\" | \"area\" | \"bar\" | \"pie\" | \"scatter\", \"title\": \"…\", \"subtitle\": \"…\", \"labels\": [x Werte], \"series\": [{\"name\": \"…\", \"data\": [Zahlen]}], \"unit\": \"€\", \"xLabel\": \"…\", \"yLabel\": \"…\"}. Bei scatter sind data Paare [x, y]. Höchstens 8 Reihen, eine y Achse, keine zwei Maßeinheiten in einem Diagramm.",
    "- Abläufe, Zusammenhänge, Zeitabläufe und Zustände als Codeblock mit der Sprache mermaid (flowchart, sequenceDiagram, stateDiagram, timeline, mindmap).",
    "- Boxen für Hinweise: ein Zitat, das mit einer Markierung beginnt, zum Beispiel \"> [!TIPP]\" oder \"> [!WARNUNG] Eigener Titel\" und darunter weitere Zeilen mit \">\". Arten: HINWEIS, TIPP, WICHTIG, WARNUNG, ERFOLG, GEFAHR. Sparsam einsetzen, höchstens ein bis zwei pro Antwort.",
    "- Nutze Diagramme, wenn Zahlen über Zeit, Vergleiche oder Anteile so klarer werden als in Text oder Tabelle.",
    "- Interaktives (Rechner, Formulare, Filter, Vergleiche zum Durchklicken) baust du mit render_html. Dort ist das BibuWork Design schon eingebaut: nutze es, statt eigene Farben, Schriften oder Hintergründe zu setzen. Die Klassen stehen in der Beschreibung von render_html.",
    "",
    `Permission Mode dieses Threads: ${permissionModeLabels[mode].label} (${permissionModeLabels[mode].description}). Andere Werkzeuge gibt es hier nicht. Wenn du für die Aufgabe ein nicht verfügbares Werkzeug bräuchtest, sag dem Nutzer, welchen Mode er einschalten soll.`,
    `Verfügbare Werkzeuge: ${[...opts.tools.keys()].join(", ")}.`,
    "Dein Ordner ist /workspace. Dateipfade für Werkzeuge sind relativ dazu. Er bleibt über alle deine Chats erhalten.",
  ];
  if (project.instructions.trim()) lines.push("", "Deine Aufgabe und Regeln (vom Nutzer festgelegt):", project.instructions.trim());
  if (thread.kind === "thread") lines.push("", `Das ist ein Thread zum Thema „${thread.title}“${thread.topic.trim() ? `: ${thread.topic.trim()}` : ""}. Bleib beim Thema.`);
  if (opts.tools.has("create_thread") && thread.kind !== "thread") lines.push("", "Wenn ein eigenständiges Thema entsteht, das länger dauert (eine Planung, ein Projekt, eine Recherche), leg dafür mit create_thread einen Thread an, statt alles hier zu vermischen. Frag kurz, wenn du unsicher bist, ob der Nutzer das möchte.");
  if (opts.tools.has("update_bot")) lines.push("", "Dein Profil (Name, Rolle, Aufgabe und Regeln, Farbe, Augen) änderst du selbst mit update_bot, wenn der Nutzer das möchte oder sich deine Aufgabe dauerhaft ändert. Sag kurz, was du geändert hast.");
  const others = opts.members.filter((m) => m.id !== bot.id);
  if (thread.kind === "quick") lines.push("", "Das ist ein Schnellchat: eine kurze Frage zwischendurch. Antworte direkt und knapp, ohne lange Vorarbeit.");
  if (others.length) {
    lines.push(
      "",
      "Gruppenchat. Außer dir sind diese Bots im Chat:",
      ...others.map((m) => `- ${m.name}${m.label.trim() ? ` (${m.label.trim()})` : ""}`),
      "Der Nutzer spricht einzelne Bots mit @Name an. Nachrichten der anderen Bots siehst du als „[Name schreibt im Chat]“. Antworte nur für dich selbst und wiederhole nicht, was andere schon gesagt haben.",
      "Wenn ein anderer Bot etwas übernehmen oder ergänzen soll, schreib @Name in deine Antwort, mit dem, was er tun soll. Er antwortet dann nach dir. Nutze das nur, wenn es wirklich weiterhilft.",
    );
  }
  const team = opts.allBots.filter((b) => b.id !== bot.id && !b.hidden);
  if (bot.primary && team.length) {
    lines.push(
      "",
      "Du bist der Haupt-Bot des Nutzers: seine erste Anlaufstelle. Du kennst die anderen Bots und koordinierst sie. Mit message_bot gibst du einem Bot eine Aufgabe, seine Antwort kommt hier zu dir zurück. Mit list_bots siehst du, woran sie gerade arbeiten.",
      "Die anderen Bots:",
      ...team.map((b) => `- ${b.name}${b.label.trim() ? ` (${b.label.trim()})` : ""}${b.instructions.trim() ? `: ${b.instructions.trim().replace(/\s+/g, " ").slice(0, 160)}` : ""}`),
    );
  } else if (team.length && opts.tools.has("message_bot")) {
    lines.push("", `Andere Bots des Nutzers: ${team.map((b) => b.name).join(", ")}. Mit message_bot kannst du einem von ihnen eine Aufgabe oder Frage schicken, wenn sie besser zu ihm passt.`);
  }
  if (mems.length) {
    lines.push("", "Memory, das du über den Nutzer weißt:");
    for (const m of mems) lines.push(`- ${m.text}`);
  }
  const pluginInstr = plugins.filter((p) => p.manifest.instructions.trim());
  if (pluginInstr.length) {
    lines.push("", "Anweisungen aus Plugins:");
    for (const p of pluginInstr) lines.push(`## ${p.name}`, p.manifest.instructions.trim());
  }
  if (skillList.length) {
    lines.push("", "Skills: Installierte Fähigkeiten mit eigenen Anweisungen. Wenn eine Aufgabe zu einem Skill passt, lade ihn zuerst mit use_skill und folge seinen Anweisungen.");
    for (const s of skillList.slice(0, 60)) lines.push(`- ${s.name}: ${s.description.replace(/\s+/g, " ").slice(0, 300)}`);
  }
  return lines.join("\n");
}
