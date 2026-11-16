import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";

export type GlyphMotion = "flame" | "spin" | "type" | "write" | "fly" | "scan" | "pulse" | "ring" | "glide" | "plug" | "twinkle" | "bob";

type Glyph = { icon: IconName; motion: GlyphMotion; tone?: "fire" | "warn" | "accent" };

const glyphs: Record<string, Glyph> = {
  web_fetch: { icon: "flame", motion: "flame", tone: "fire" },
  web_search: { icon: "flame", motion: "flame", tone: "fire" },
  browser: { icon: "globe", motion: "spin" },
  shell: { icon: "terminal", motion: "type" },
  read_file: { icon: "fileSearch", motion: "scan" },
  list_files: { icon: "folderOpen", motion: "bob" },
  write_file: { icon: "write", motion: "write" },
  share_file: { icon: "link", motion: "pulse" },
  send_email: { icon: "send", motion: "fly", tone: "warn" },
  render_html: { icon: "canvas", motion: "pulse" },
  export_docx: { icon: "file", motion: "bob" },
  remember: { icon: "brain", motion: "pulse" },
  schedule_wakeup: { icon: "alarm", motion: "ring" },
  request_mode: { icon: "shield", motion: "pulse", tone: "warn" },
  screen: { icon: "pointer", motion: "glide", tone: "warn" },
  use_skill: { icon: "sparkles", motion: "twinkle", tone: "accent" },
  read_skill_file: { icon: "sparkles", motion: "twinkle", tone: "accent" },
};

export function glyphFor(toolName: string): Glyph {
  const g = glyphs[toolName];
  if (g) return g;
  if (toolName.startsWith("mcp__")) return { icon: "plug", motion: "plug" };
  return { icon: "box", motion: "bob" };
}

export function ToolGlyph({ toolName, active }: { toolName: string; active: boolean }) {
  const g = glyphFor(toolName);
  return (
    <span className={`glyph${active ? " on" : ""}`} data-motion={g.motion} data-tone={g.tone}>
      <Icon name={g.icon} />
    </span>
  );
}
