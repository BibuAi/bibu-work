import { z } from "zod";

export const permissionModes = ["text", "browser", "full", "screen"] as const;
export const PermissionMode = z.enum(permissionModes);
export type PermissionMode = z.infer<typeof PermissionMode>;

export const permissionModeLabels: Record<PermissionMode, { label: string; description: string }> = {
  text: { label: "Text", description: "Web lesen über Firecrawl, Dateien im Projekt" },
  browser: { label: "Browser", description: "Zusätzlich Browser über Browserless und Verbindungen" },
  full: { label: "Voll", description: "Zusätzlich Shell in der Box und Plugins" },
  screen: { label: "Bildschirm", description: "Zusätzlich Maus und Tastatur auf einem Desktop in der Box, jede Sitzung nur mit Freigabe" },
};

const rank: Record<PermissionMode, number> = { text: 0, browser: 1, full: 2, screen: 3 };

export function modeAllows(mode: PermissionMode, required: PermissionMode): boolean {
  return rank[mode] >= rank[required];
}

export type ToolCategory = "core" | "web" | "browser" | "shell" | "mcp" | "plugin" | "screen";

export const toolCategoryMinMode: Record<ToolCategory, PermissionMode> = {
  core: "text",
  web: "text",
  browser: "browser",
  mcp: "browser",
  shell: "full",
  plugin: "full",
  screen: "screen",
};
