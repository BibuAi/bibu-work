import { and, eq, isNull, or } from "drizzle-orm";
import { memories, projects, type threads } from "@bibu/db";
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
}): Promise<string> {
  const { thread } = opts;
  const [settings, project, plugins, skillList] = await Promise.all([
    getUserSettings(opts.userId),
    thread.projectId ? db.select().from(projects).where(and(eq(projects.id, thread.projectId), eq(projects.userId, opts.userId))).then((r) => r[0] ?? null) : null,
    enabledPlugins(opts.userId),
    opts.tools.has("use_skill") ? enabledSkills(opts.userId) : Promise.resolve([]),
  ]);
  const mems = settings.memoryEnabled
    ? await db
        .select()
        .from(memories)
        .where(and(eq(memories.userId, opts.userId), thread.projectId ? or(isNull(memories.projectId), eq(memories.projectId, thread.projectId)) : isNull(memories.projectId)))
    : [];
  const mode = thread.permissionMode as PermissionMode;
  const now = new Date();
  const lines: string[] = [
    "Du bist BibuWork, ein selbst gehosteter Arbeitsagent für eine Familie. Du erledigst Aufgaben selbstständig Schritt für Schritt mit den verfügbaren Werkzeugen und berichtest knapp und klar.",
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
    "Der Projektordner ist /workspace. Dateipfade für Werkzeuge sind relativ dazu.",
  ];
  if (project) {
    lines.push("", `Projekt: ${project.name}`);
    if (project.instructions.trim()) lines.push("Anweisungen für dieses Projekt:", project.instructions.trim());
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
