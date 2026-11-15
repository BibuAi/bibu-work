import { z } from "zod";
import { normalizeRelPath, stripWorkspacePrefix } from "@bibu/shared";
import { defineTool, truncate } from "../types";
import { registerAgentFile } from "../../services/files";

const rel = (p: string) => normalizeRelPath(stripWorkspacePrefix(p));

export const readFileTool = defineTool({
  name: "read_file",
  category: "core",
  description: "Liest eine Textdatei aus dem Projektordner (/workspace). Pfade sind relativ zum Projektordner.",
  schema: z.object({
    path: z.string().min(1),
    maxBytes: z.number().int().min(100).max(400_000).default(120_000),
  }),
  label: (i) => i.path,
  async execute(input, ctx) {
    const runner = await ctx.runner();
    const r = await runner.readFile(ctx.workspace, rel(input.path), "utf8", input.maxBytes);
    if (r.content.includes("\u0000")) return { output: `Die Datei ${input.path} ist binär (${r.size} Bytes) und kann nicht als Text gelesen werden.`, isError: true };
    return {
      output: `${r.content}${r.truncated ? `\n\n[gekürzt, Datei hat ${r.size} Bytes]` : ""}`,
      summary: `${r.size} Bytes`,
    };
  },
});

export const writeFileTool = defineTool({
  name: "write_file",
  category: "core",
  description:
    "Schreibt eine Textdatei in den Projektordner (/workspace) und zeigt sie dem Nutzer als Download. Überschreibt vorhandene Dateien. Ordner werden angelegt.",
  schema: z.object({ path: z.string().min(1), content: z.string() }),
  label: (i) => i.path,
  async execute(input, ctx) {
    const runner = await ctx.runner();
    const r = await runner.writeFile(ctx.workspace, rel(input.path), input.content, "utf8");
    const file = await registerAgentFile({ userId: ctx.userId, root: ctx.workspace, rel: r.path, threadId: ctx.threadId, projectId: ctx.projectId, size: r.size });
    ctx.emit({ type: "files.changed" });
    return { output: `Gespeichert: ${r.path} (${r.size} Bytes)`, summary: `${r.size} Bytes`, fileIds: [file.id] };
  },
});

export const listFilesTool = defineTool({
  name: "list_files",
  category: "core",
  description: "Listet Dateien und Ordner im Projektordner (/workspace).",
  schema: z.object({ path: z.string().default("."), recursive: z.boolean().default(false) }),
  label: (i) => i.path,
  async execute(input, ctx) {
    const runner = await ctx.runner();
    const p = input.path === "." ? "" : rel(input.path);
    const entries = await runner.listFiles(ctx.workspace, p, input.recursive);
    if (!entries.length) return { output: "Der Ordner ist leer.", summary: "leer" };
    const lines = entries.map((e) => `${e.type === "dir" ? "d" : "f"} ${e.path}${e.type === "file" ? ` (${e.size} B)` : ""}`);
    return { output: truncate(lines.join("\n"), 20_000), summary: `${entries.length} Einträge` };
  },
});

export const shareFileTool = defineTool({
  name: "share_file",
  category: "core",
  description:
    "Zeigt eine vorhandene Datei aus dem Projektordner dem Nutzer im Chat als Ergebnis mit Vorschau und Download. Nutze das für Dateien, die per shell erzeugt wurden.",
  schema: z.object({ path: z.string().min(1) }),
  label: (i) => i.path,
  async execute(input, ctx) {
    const runner = await ctx.runner();
    const p = rel(input.path);
    const entries = await runner.listFiles(ctx.workspace, p.split("/").slice(0, -1).join("/"), false);
    const entry = entries.find((e) => e.path === p);
    if (!entry || entry.type !== "file") return { output: `Datei nicht gefunden: ${input.path}`, isError: true };
    const file = await registerAgentFile({ userId: ctx.userId, root: ctx.workspace, rel: p, threadId: ctx.threadId, projectId: ctx.projectId, size: entry.size });
    return { output: `Datei geteilt: ${p}`, summary: p, fileIds: [file.id] };
  },
});
