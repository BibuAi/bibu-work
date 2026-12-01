import { z } from "zod";
import { defineTool, type ToolContext } from "../types";
import { registerAgentFile } from "../../services/files";
import { DISPLAY, assertScreenAllowed, screenSession, startScreenSession, stopScreenSession } from "../../services/screen";
import { shellQuote } from "../../agent/delegate";

const KEY = /^[A-Za-z0-9_+]{1,40}$/;

const Input = z.object({
  action: z.enum(["start", "screenshot", "click", "double_click", "right_click", "move", "type", "key", "scroll", "stop"]),
  x: z.number().int().min(0).max(4000).optional(),
  y: z.number().int().min(0).max(4000).optional(),
  text: z.string().max(5000).optional(),
  keys: z.string().max(80).optional(),
  direction: z.enum(["up", "down", "left", "right"]).default("down"),
  amount: z.number().int().min(1).max(20).default(3),
});
type Input = z.infer<typeof Input>;

export function xdo(input: Input): string | { error: string } {
  const at = input.x !== undefined && input.y !== undefined ? `mousemove ${input.x} ${input.y} ` : "";
  switch (input.action) {
    case "move":
      return at ? `xdotool ${at.trim()}` : { error: "move braucht x und y" };
    case "click":
      return `xdotool ${at}click 1`;
    case "double_click":
      return `xdotool ${at}click --repeat 2 --delay 120 1`;
    case "right_click":
      return `xdotool ${at}click 3`;
    case "type":
      return input.text ? `xdotool type --delay 30 -- ${shellQuote(input.text)}` : { error: "type braucht text" };
    case "key": {
      const keys = (input.keys ?? "").split(/\s+/).filter(Boolean);
      if (!keys.length || !keys.every((k) => KEY.test(k))) return { error: "key braucht Tasten wie ctrl+l oder Return" };
      return `xdotool key -- ${keys.join(" ")}`;
    }
    case "scroll": {
      const button = { up: 4, down: 5, left: 6, right: 7 }[input.direction];
      return `xdotool ${at}click --repeat ${input.amount} --delay 60 ${button}`;
    }
    default:
      return "true";
  }
}

async function snapshot(ctx: ToolContext): Promise<{ fileId: string; size: number } | null> {
  const runner = await ctx.box();
  const rel = `.bibu/screen/${Date.now()}.jpg`;
  const r = await runner.exec(ctx.boxKey, `mkdir -p /workspace/.bibu/screen && DISPLAY=${DISPLAY} import -window root -resize '1280x800>' -quality 60 /workspace/${rel} && stat -c %s /workspace/${rel}`, {
    timeoutSec: 30,
    signal: ctx.signal,
  });
  if (r.exitCode !== 0) return null;
  const size = Number(r.stdout.trim());
  const file = await registerAgentFile({ userId: ctx.userId, root: ctx.workspace, rel, threadId: ctx.threadId, projectId: ctx.projectId, size });
  return { fileId: file.id, size };
}

export const screenTool = defineTool({
  name: "screen",
  category: "screen",
  description:
    "Bedient einen Linux Desktop in der Box mit Maus und Tastatur (1280x800). Zuerst start, das braucht jedes Mal eine Freigabe des Nutzers und gilt nur für eine begrenzte Zeit. Danach screenshot, click (x, y), double_click, right_click, move, type (text), key (keys, zum Beispiel ctrl+l oder Return), scroll (direction, amount) und stop. Nach jeder Aktion siehst du einen neuen Screenshot.",
  schema: Input,
  label: (i) => `${i.action}${i.x !== undefined ? ` ${i.x},${i.y}` : ""}${i.text ? ` ${i.text.slice(0, 40)}` : ""}${i.keys ? ` ${i.keys}` : ""}`,
  classify: (i) => (i.action === "start" ? [{ rule: "screen.control" as const, detail: "Bildschirm Sitzung starten" }] : []),
  async execute(input, ctx) {
    await assertScreenAllowed(ctx.userId);
    if (input.action === "stop") {
      stopScreenSession(ctx.threadId, "vom Agenten beendet");
      return { output: "Bildschirm Sitzung beendet.", summary: "beendet" };
    }
    const runner = await ctx.box();
    if (!runner.info.capabilities.includes("screen")) return { output: "Der Runner dieses Threads hat keinen Bildschirm.", isError: true };
    if (input.action === "start") {
      const s = await startScreenSession({ userId: ctx.userId, threadId: ctx.threadId, boxKey: ctx.boxKey, runner });
      const shot = await snapshot(ctx);
      return { output: `Bildschirm Sitzung läuft bis ${s.expiresAt}. Der aktuelle Screenshot ist angehängt.`, summary: "gestartet", fileIds: shot ? [shot.fileId] : [] };
    }
    if (!screenSession(ctx.threadId).active) return { output: "Keine freigegebene Bildschirm Sitzung. Rufe zuerst screen mit action start auf.", isError: true };
    if (input.action !== "screenshot") {
      const cmd = xdo(input);
      if (typeof cmd !== "string") return { output: cmd.error, isError: true };
      const r = await runner.exec(ctx.boxKey, `export DISPLAY=${DISPLAY}; ${cmd} && sleep 0.6`, { timeoutSec: 60, signal: ctx.signal });
      if (r.exitCode !== 0) return { output: `Aktion fehlgeschlagen: ${r.stderr.slice(0, 500)}`, isError: true };
    }
    const shot = await snapshot(ctx);
    return { output: `${input.action} ausgeführt. Der aktuelle Screenshot ist angehängt.`, summary: input.action, fileIds: shot ? [shot.fileId] : [] };
  },
});
