import { modeAllows, toolCategoryMinMode, type PermissionMode } from "@bibu/shared";
import type { ToolDef } from "./types";
import { shellTool } from "./builtin/shell";
import { listFilesTool, readFileTool, shareFileTool, writeFileTool } from "./builtin/files";
import { webFetchTool, webSearchTool } from "./builtin/web";
import { browserTool } from "./builtin/browser";
import { exportDocxTool, renderHtmlTool } from "./builtin/output";
import { rememberTool, requestModeTool, scheduleWakeupTool } from "./builtin/agent";
import { createThreadTool, listBotsTool, messageBotTool, updateBotTool } from "./builtin/bots";
import { sendEmailTool } from "./builtin/mail";
import { screenTool } from "./builtin/screen";
import { readSkillFileTool, useSkillTool } from "./builtin/skills";
import { mcpToolsFor } from "../services/mcp";
import { pluginToolsFor } from "../services/plugins";
import { enabledSkills } from "../services/skills";
import { log } from "../log";

export const builtinTools: ToolDef[] = [
  readFileTool,
  writeFileTool,
  listFilesTool,
  shareFileTool,
  webFetchTool,
  webSearchTool,
  renderHtmlTool,
  exportDocxTool,
  rememberTool,
  scheduleWakeupTool,
  listBotsTool,
  messageBotTool,
  updateBotTool,
  createThreadTool,
  requestModeTool,
  sendEmailTool,
  browserTool,
  shellTool,
  screenTool,
];

const privateBlocked = new Set(["web_fetch", "web_search", "browser", "send_email"]);

export async function toolsForThread(userId: string, mode: PermissionMode, opts: { privat?: boolean; screen?: boolean } = {}): Promise<Map<string, ToolDef>> {
  const all: ToolDef[] = builtinTools.filter((t) => !(opts.privat && privateBlocked.has(t.name)) && (t.category !== "screen" || opts.screen === true));
  if ((await enabledSkills(userId)).length) all.push(useSkillTool, readSkillFileTool);
  if (modeAllows(mode, toolCategoryMinMode.mcp) && !opts.privat) {
    all.push(...(await mcpToolsFor(userId).catch((err) => (log.warn({ err }, "MCP Werkzeuge nicht geladen"), []))));
  }
  if (modeAllows(mode, toolCategoryMinMode.plugin)) {
    all.push(...(await pluginToolsFor(userId).catch((err) => (log.warn({ err }, "Plugin Werkzeuge nicht geladen"), []))));
  }
  const offered = new Map<string, ToolDef>();
  for (const t of all) if (modeAllows(mode, toolCategoryMinMode[t.category])) offered.set(t.name, t);
  return offered;
}
