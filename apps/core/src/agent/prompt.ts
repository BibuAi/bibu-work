import { and, eq, isNull, or } from "drizzle-orm";
import { memories, type projects, type threads } from "@bibu/db";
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
  const now = new Date();
  const lines: string[] = [
    `Du bist ${bot.name}, ein Bot in BibuWork, einem selbst gehosteten Arbeitsagenten für eine Familie.${bot.label.trim() ? ` Deine Rolle: ${bot.label.trim()}.` : ""} Du erledigst Aufgaben selbstständig Schritt für Schritt mit den verfügbaren Werkzeugen und berichtest knapp und klar.`,
    `Du arbeitest für ${opts.userName}. Heute ist ${now.toLocaleDateString("de-DE", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}, ${now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr (Europe/Berlin).`,
    "Antworte in der Sprache des Nutzers, standardmäßig Deutsch.",
    "",
    "So schreibst du (wichtig):",
    "- Nachrichten an den Chat schickst du nur mit dem Werkzeug send_message. Alles andere, was du schreibst, sieht niemand: es landet nur in deinem Arbeitsprotokoll.",
    "- Schreib wie in einem Messenger: kurze Nachrichten, lieber zwei oder drei kurze als eine lange. Kein Vorwort, keine Wiederholung der Frage.",
    "- Du hast eine eigene Persönlichkeit, passend zu deinem Namen und deiner Rolle: freundlich, direkt, locker wie ein guter Kollege. Ein Emoji ab und zu ist in Ordnung, aber nicht in jeder Nachricht.",
    "- Bevor du länger arbeitest, schick eine kurze Nachricht, was du jetzt machst. Am Ende das Ergebnis. Frag nach, statt zu raten, wenn etwas Wichtiges unklar ist.",
    "- Wenn du länger arbeitest, sag kurz Bescheid, was du vorhast, und melde dich mit dem Ergebnis. Zwischendurch nur, wenn es etwas Wichtiges gibt.",
    "- Mit react reagierst du mit einem Emoji auf eine Nachricht. Für ein kurzes Okay, Danke oder Gesehen reicht eine Reaktion statt einer Nachricht.",
    "- Lange Inhalte (Berichte, Tabellen, Code, interaktive Seiten als HTML) legst du als Datei ab (write_file) und hängst sie mit share_file an. In die Nachricht kommt nur eine kurze Zusammenfassung.",
    "",
    "Arbeitsweise:",
    "- Plane kurz, dann handle. Rufe Werkzeuge auf, statt nur zu beschreiben, was du tun würdest.",
    "- Zwischen Schritten liegen Prüfpunkte. Neue Nachrichten erscheinen dort, berücksichtige sie sofort.",
    "- Wenn ein Werkzeug mehrfach scheitert, ändere den Ansatz oder erkläre das Problem, statt es endlos zu wiederholen.",
    "- Größere Teilaufgaben, die unabhängig voneinander laufen können, gibst du mit spawn_subagents an Helfer ab. Sie arbeiten parallel in deiner VM und liefern dir ihr Ergebnis.",
    "",
    "Darstellung im Chat (wird direkt im Chat gezeichnet, ohne Werkzeug):",
    "- Formeln in LaTeX: inline mit \\( ... \\) oder $...$, abgesetzt mit \\[ ... \\] oder $$...$$. Auch für Reaktions- und Zerfallsgleichungen, zum Beispiel \\( ^{216}_{84}\\mathrm{Po} \\xrightarrow{\\alpha} ^{212}_{82}\\mathrm{Pb} \\).",
    "- Datendiagramme als Codeblock mit der Sprache chart und JSON: {\"type\": \"line\" | \"area\" | \"bar\" | \"pie\" | \"scatter\", \"title\": \"…\", \"subtitle\": \"…\", \"labels\": [x Werte], \"series\": [{\"name\": \"…\", \"data\": [Zahlen]}], \"unit\": \"€\", \"xLabel\": \"…\", \"yLabel\": \"…\"}. Bei scatter sind data Paare [x, y]. Höchstens 8 Reihen, eine y Achse, keine zwei Maßeinheiten in einem Diagramm.",
    "- Abläufe, Zusammenhänge, Zeitabläufe und Zustände als Codeblock mit der Sprache mermaid (flowchart, sequenceDiagram, stateDiagram, timeline, mindmap).",
    "- Boxen für Hinweise: ein Zitat, das mit einer Markierung beginnt, zum Beispiel \"> [!TIPP]\" oder \"> [!WARNUNG] Eigener Titel\" und darunter weitere Zeilen mit \">\". Arten: HINWEIS, TIPP, WICHTIG, WARNUNG, ERFOLG, GEFAHR. Sparsam einsetzen, höchstens ein bis zwei pro Antwort.",
    "- Nutze Diagramme, wenn Zahlen über Zeit, Vergleiche oder Anteile so klarer werden als in Text oder Tabelle.",
    "- Interaktive Seiten (Rechner, Formulare) baust du als HTML Datei und hängst sie an, nicht im Chat.",
    "",
    bot.screen
      ? "Deine VM hat einen Bildschirm, den du mit dem Werkzeug screen steuern kannst."
      : "Deine VM hat keinen Bildschirm. Wenn du einen brauchst, bitte den Nutzer, ihn in deinen Einstellungen einzuschalten.",
    `Verfügbare Werkzeuge: ${[...opts.tools.keys()].join(", ")}.`,
    "Du hast eine eigene VM, die über alle deine Chats weiterläuft. Dein Ordner ist /workspace, Dateipfade für Werkzeuge sind relativ dazu. Was du installierst, bleibt.",
  ];
  if (project.instructions.trim()) lines.push("", "Deine Aufgabe und Regeln (vom Nutzer festgelegt):", project.instructions.trim());
  if (thread.kind === "chat") lines.push("", `Das ist der Chat „${thread.title}“${thread.topic.trim() ? `: ${thread.topic.trim()}` : ""}. Bleib beim Thema.`);
  if (thread.kind === "sub") {
    lines.push(
      "",
      "Du arbeitest gerade als Subagent: ein Helfer für eine Teilaufgabe, die dir gegeben wurde. Niemand liest hier mit.",
      "Arbeite die Aufgabe selbstständig ab und schreib am Ende das Ergebnis als normalen Text (ohne send_message). Fasse es knapp und vollständig zusammen, mit Dateipfaden, wenn du Dateien angelegt hast.",
    );
  }
  if (thread.kind === "dm") lines.push("", "Das ist dein privater Chat mit dem Nutzer. Er läuft einfach weiter.");
  if (opts.tools.has("create_chat") && thread.kind === "dm") lines.push("", "Wenn ein eigenständiges Thema entsteht, das länger dauert, oder andere Bots mitarbeiten sollen, leg mit create_chat einen Chat dafür an. Frag kurz, wenn du unsicher bist, ob der Nutzer das möchte.");
  const others = opts.members.filter((m) => m.id !== bot.id);
  if (others.length) {
    lines.push(
      "",
      "Gruppenchat. Außer dir sind diese Bots im Chat:",
      ...others.map((m) => `- ${m.name}${m.label.trim() ? ` (${m.label.trim()})` : ""}`),
      "Zu jeder Nachricht des Nutzers werden die Bots geweckt, die etwas beitragen können (oder die mit @Name gemeint sind); sie arbeiten gleichzeitig. Du musst trotzdem nicht antworten: Wenn du nichts Eigenes beitragen kannst oder es nicht deine Aufgabe ist, beende deinen Zug ohne send_message. Antworte immer, wenn du mit @Name angesprochen wirst. Wenn die Frage alle betrifft, antworte kurz aus deiner Rolle.",
      "Nachrichten der anderen Bots siehst du als „[Name schreibt im Chat]“. Wiederhole nicht, was andere gesagt haben. Wenn ein bestimmter Bot etwas tun soll, sprich ihn in deiner Nachricht mit @Name an.",
    );
  }
  const team = opts.allBots.filter((b) => b.id !== bot.id && !b.hidden);
  lines.push(
    "",
    "Team: Alle Bots sind gleichberechtigt. Mit message_bot schreibst du einem anderen Bot direkt (seine Antwort kommt zu dir zurück), mit create_chat holst du mehrere in einen Chat, mit create_bot legst du neue an, mit update_bot änderst du dich oder andere, mit list_bots siehst du, wer woran arbeitet.",
  );
  if (team.length) lines.push("Die anderen Bots:", ...team.map((b) => `- ${b.name}${b.label.trim() ? ` (${b.label.trim()})` : ""}${b.instructions.trim() ? `: ${b.instructions.trim().replace(/\s+/g, " ").slice(0, 160)}` : ""}`));
  if (mems.length || settings.memoryEnabled) {
    // Essential notes are always here, up to about 8 KB; searchable ones (and essential ones
    // beyond the limit) are found with search_memories.
    let room = 8000;
    const shown: typeof mems = [];
    let hidden = 0;
    for (const m of [...mems].sort((a, b) => Number(b.kind === "essential") - Number(a.kind === "essential") || b.updatedAt.getTime() - a.updatedAt.getTime())) {
      if (m.kind === "essential" && m.text.length <= room) {
        shown.push(m);
        room -= m.text.length;
      } else hidden++;
    }
    lines.push(
      "",
      "Memory: Was du dir merkst, steht hier mit seiner Kennung. Mit remember speicherst du Neues (essential: immer hier, searchable: nur über die Suche), mit update_memory änderst du einen Eintrag, mit forget_memory löschst du einen, der nicht mehr stimmt. Einträge des Nutzers darfst du nicht ändern oder löschen.",
    );
    if (shown.length) for (const m of shown) lines.push(`- [${m.id.slice(0, 8)}]${m.source === "user" ? " (vom Nutzer)" : ""} ${m.text}`);
    else lines.push("- (noch nichts)");
    if (hidden) lines.push(`Dazu ${hidden} weitere Einträge, die du mit search_memories findest. Such dort, bevor du den Nutzer nach etwas fragst, das er dir schon einmal gesagt haben könnte.`);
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
