import { z } from "zod";
import { normalizeRelPath, stripWorkspacePrefix } from "@bibu/shared";
import { defineTool } from "../types";
import { markdownToDocx } from "../../services/docx";
import { registerAgentFile, sanitizeName } from "../../services/files";

export const renderHtmlTool = defineTool({
  name: "render_html",
  category: "core",
  description:
    "Zeigt dem Nutzer eine HTML Seite direkt im Chat an, zum Beispiel interaktive Tabellen, Diagramme oder Rechner. Läuft in einem abgeschotteten iframe ohne Netzwerkzugriff. Inline CSS und JavaScript, keine externen Skripte. Optional zusätzlich als Datei speichern.",
  schema: z.object({
    title: z.string().min(1).max(120),
    html: z.string().min(1).max(500_000),
    saveAs: z.string().optional().describe("Optionaler Dateiname im Projektordner, zum Beispiel bericht.html"),
  }),
  label: (i) => i.title,
  async execute(input, ctx) {
    const fileIds: string[] = [];
    if (input.saveAs) {
      const runner = await ctx.runner();
      const rel = normalizeRelPath(stripWorkspacePrefix(input.saveAs.endsWith(".html") ? input.saveAs : `${input.saveAs}.html`));
      const w = await runner.writeFile(ctx.workspace, rel, input.html, "utf8");
      const f = await registerAgentFile({ userId: ctx.userId, root: ctx.workspace, rel: w.path, threadId: ctx.threadId, projectId: ctx.projectId, size: w.size });
      fileIds.push(f.id);
    }
    return { output: `HTML "${input.title}" wird im Chat angezeigt.`, summary: input.title, html: { title: input.title, html: input.html }, fileIds };
  },
});

export const exportDocxTool = defineTool({
  name: "export_docx",
  category: "core",
  description:
    "Erstellt ein Word Dokument (.docx) aus Markdown (Überschriften mit #, Listen mit -, Tabellen mit |, **fett**, *kursiv*) und legt es im Projektordner ab. Der Nutzer bekommt es als Download.",
  schema: z.object({
    filename: z.string().min(1).max(160),
    title: z.string().max(200).optional(),
    markdown: z.string().min(1),
  }),
  label: (i) => i.filename,
  async execute(input, ctx) {
    const buf = await markdownToDocx(input.title, input.markdown);
    const name = sanitizeName(input.filename.endsWith(".docx") ? input.filename : `${input.filename}.docx`);
    const dir = input.filename.includes("/") ? normalizeRelPath(stripWorkspacePrefix(input.filename)).split("/").slice(0, -1).join("/") : "";
    const rel = dir ? `${dir}/${name}` : name;
    const runner = await ctx.runner();
    const w = await runner.writeFile(ctx.workspace, rel, buf.toString("base64"), "base64");
    const f = await registerAgentFile({ userId: ctx.userId, root: ctx.workspace, rel: w.path, threadId: ctx.threadId, projectId: ctx.projectId, size: w.size });
    ctx.emit({ type: "files.changed" });
    return { output: `Word Dokument erstellt: ${w.path} (${w.size} Bytes)`, summary: w.path, fileIds: [f.id] };
  },
});
