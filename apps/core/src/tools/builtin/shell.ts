import { z } from "zod";
import { terminalLog } from "@bibu/db";
import { db } from "../../db";
import { classifyShell } from "@bibu/shared";
import { defineTool, truncate, type ToolContext } from "../types";
import { boxRunEnv } from "../../http/routes/boxapi";

let lastTs = 0;
function nextTs(): Date {
  lastTs = Math.max(Date.now(), lastTs + 1);
  return new Date(lastTs);
}

export function terminalWriter(ctx: ToolContext) {
  const buffer: Array<{ stream: "stdout" | "stderr" | "cmd"; data: string; at: Date }> = [];
  let flushing: Promise<void> = Promise.resolve();
  const flush = () => {
    if (!buffer.length) return flushing;
    const rows = buffer.splice(0, buffer.length);
    flushing = flushing.then(() =>
      db
        .insert(terminalLog)
        .values(rows.map((r) => ({ userId: ctx.userId, threadId: ctx.threadId, toolCallId: ctx.toolCallId, stream: r.stream, data: r.data, createdAt: r.at })))
        .then(() => undefined, () => undefined),
    );
    return flushing;
  };
  const timer = setInterval(() => void flush(), 500);
  return {
    write(stream: "stdout" | "stderr" | "cmd", data: string) {
      const at = nextTs();
      buffer.push({ stream, data, at });
      ctx.emit({ type: "terminal", toolCallId: ctx.toolCallId, stream, data, at: at.toISOString() });
    },
    async close() {
      clearInterval(timer);
      await flush();
    },
  };
}

export const shellTool = defineTool({
  name: "shell",
  category: "shell",
  description:
    "Führt einen Bash Befehl in der Box dieses Threads aus (Debian mit Node, Python, git, curl). Das Arbeitsverzeichnis /workspace ist der Projektordner. Ausgabe wird gekürzt zurückgegeben. Nutze das für Skripte und Datenverarbeitung. Die Box läuft ohne root Rechte, Pakete installierst du mit pip install --user oder npm im Projekt, apt ist nicht verfügbar. Internet gibt es je nach Thread Einstellung gar nicht, nur für freigegebene Domains oder offen über einen Proxy, private Netze sind immer gesperrt.",
  schema: z.object({
    command: z.string().min(1).describe("Bash Befehl"),
    cwd: z.string().optional().describe("Unterordner von /workspace"),
    timeoutSec: z.number().int().min(1).max(1800).default(180).describe("Zeitlimit in Sekunden"),
  }),
  label: (i) => i.command.split("\n")[0]?.slice(0, 80) ?? "",
  classify: (i) => classifyShell(i.command),
  async execute(input, ctx) {
    const runner = await ctx.box();
    const term = terminalWriter(ctx);
    term.write("cmd", `$ ${input.command}\n`);
    try {
      const r = await runner.exec(ctx.threadId, input.command, {
        cwd: input.cwd,
        timeoutSec: input.timeoutSec,
        env: boxRunEnv(ctx.threadId, ctx.userId, input.timeoutSec),
        signal: ctx.signal,
        onOutput: (stream, data) => term.write(stream, data),
      });
      term.write("cmd", `\n[exit ${r.exitCode}${r.timedOut ? ", Zeitlimit" : ""} · ${(r.durationMs / 1000).toFixed(1)} s]\n`);
      ctx.emit({ type: "files.changed" });
      const parts = [`exit_code: ${r.exitCode}${r.timedOut ? " (Zeitlimit erreicht)" : ""}`];
      if (r.stdout) parts.push(`stdout:\n${truncate(r.stdout, 16_000)}`);
      if (r.stderr) parts.push(`stderr:\n${truncate(r.stderr, 8_000)}`);
      return { output: parts.join("\n\n"), summary: `exit ${r.exitCode}`, isError: r.exitCode !== 0 };
    } finally {
      await term.close();
    }
  },
});
