"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";

export type GlyphKind =
  | "fire"
  | "browser"
  | "terminal"
  | "read"
  | "write"
  | "folder"
  | "share"
  | "send"
  | "alarm"
  | "screen"
  | "skill"
  | "plug"
  | "blocks"
  | "layout"
  | "export"
  | "bookmark"
  | "shield"
  | "box"
  | "think"
  | "idea"
  | "moon";

const byTool: Record<string, GlyphKind> = {
  web_fetch: "fire",
  web_search: "fire",
  browser: "browser",
  shell: "terminal",
  read_file: "read",
  write_file: "write",
  list_files: "folder",
  share_file: "share",
  send_email: "send",
  schedule_wakeup: "alarm",
  screen: "screen",
  use_skill: "skill",
  read_skill_file: "skill",
  render_html: "layout",
  export_docx: "export",
  remember: "bookmark",
  request_mode: "shield",
};

export function glyphFor(toolName: string): GlyphKind {
  const k = byTool[toolName];
  if (k) return k;
  if (toolName.startsWith("mcp__")) return "plug";
  if (toolName.startsWith("plugin__")) return "blocks";
  return "box";
}

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeReduced(cb: () => void): () => void {
  const m = window.matchMedia(REDUCED);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => true);
}

type Pt = readonly [number, number];
type FlameFrame = { main: Pt; right: Pt; left: Pt; inner: Pt };

const r2 = (n: number) => Math.round(n * 100) / 100;

function flamePath({ main: [mx, my], right: [rx, ry], left: [lx, ly], inner: [ix, iy] }: FlameFrame): string {
  return [
    "M8.4 21.2",
    "C6.2 20.2 4.9 18.3 4.9 16.1",
    `C4.9 15.2 ${r2(lx - 0.5)} ${r2(ly + 0.6)} ${lx} ${ly}`,
    `C${r2(lx + 0.3)} ${r2(ly + 0.6)} 6.4 14.9 6.9 15.1`,
    "C6.7 11.6 8 9.6 9.6 7.8",
    `C10.8 6.4 ${r2(mx + 0.4)} ${r2(my + 2)} ${mx} ${my}`,
    `C${r2(mx + 2.7)} ${r2(my + 1)} 15 5.9 14.7 9.7`,
    `C15.2 9.2 ${r2(rx - 0.6)} ${r2(ry + 0.2)} ${rx} ${ry}`,
    `C${r2(rx + 0.3)} ${r2(ry + 1.7)} 17.3 11.6 18.1 13`,
    "C19.6 15.6 18.6 19.6 15.6 21",
    "C15.8 19.5 15 18.3 14 17.3",
    `C13 16.2 ${r2(ix + 0.2)} ${r2(iy + 1.8)} ${ix} ${iy}`,
    `C${r2(ix - 0.9)} ${r2(iy + 2)} 9.4 16.4 8.9 18.3`,
    "C8.7 19.2 8.5 20.2 8.4 21.2Z",
  ].join("");
}

const FLAME_FRAMES: FlameFrame[] = [
  { main: [10.9, 2.6], right: [16.4, 8.6], left: [5.7, 13.9], inner: [11.8, 13.2] },
  { main: [11.9, 2.1], right: [16.9, 7.9], left: [5.3, 13.3], inner: [12.3, 12.6] },
  { main: [10.2, 3.1], right: [16, 9], left: [5.9, 14.3], inner: [11.4, 13.7] },
  { main: [11.5, 1.9], right: [16.7, 8.2], left: [5.5, 13.6], inner: [12.1, 12.8] },
];

const FLAME_STILL = flamePath(FLAME_FRAMES[0] as FlameFrame);
const FLAME_VALUES = [...FLAME_FRAMES, FLAME_FRAMES[0] as FlameFrame].map(flamePath).join(";");
const FLAME_SPLINES = Array.from({ length: FLAME_FRAMES.length }, () => ".45 0 .55 1").join(";");
const FLAME_TIMES = Array.from({ length: FLAME_FRAMES.length + 1 }, (_, i) => r2(i / FLAME_FRAMES.length)).join(";");

function Flame({ live }: { live: boolean }) {
  return (
    <>
      <path className="g-flame" d={FLAME_STILL} fill="currentColor" stroke="none">
        {live && <animate attributeName="d" dur="1.3s" repeatCount="indefinite" calcMode="spline" keyTimes={FLAME_TIMES} keySplines={FLAME_SPLINES} values={FLAME_VALUES} />}
      </path>
      {live && (
        <>
          <circle className="g-ember" cx="15.8" cy="5.2" r="0.95" fill="currentColor" stroke="none" />
          <circle className="g-ember g-ember-2" cx="7.6" cy="7.4" r="0.8" fill="currentColor" stroke="none" />
        </>
      )}
    </>
  );
}

function Browser() {
  const clip = useId();
  return (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <path d="M3 8.75h18" />
      <circle cx="5.9" cy="6.65" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="7.9" cy="6.65" r="0.6" fill="currentColor" stroke="none" />
      <clipPath id={clip}>
        <rect x="3.9" y="9.7" width="16.2" height="8.9" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <g className="g-scroll">
          <path d="M6.5 12.6h8M6.5 16.2h11M6.5 19.8h6.5M6.5 23.4h9.5" />
        </g>
      </g>
    </>
  );
}

function Terminal() {
  return (
    <>
      <rect x="2.5" y="4" width="19" height="16" rx="2.5" />
      <path className="g-prompt" d="M6.5 9.5 9.5 12l-3 2.5" />
      <path className="g-typed" d="M12 15h5" />
    </>
  );
}

const DOC = "M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8Z";
const FOLD = "M14 3v4a1 1 0 0 0 1 1h4";

function Read() {
  return (
    <>
      <path d={DOC} />
      <path d={FOLD} />
      <path className="g-lines" d="M8.5 12.5h7M8.5 16h4.5" />
      <path className="g-scan" d="M7.2 11h9.6" strokeWidth="1.4" />
    </>
  );
}

function Write() {
  return (
    <>
      <path d={DOC} />
      <path d={FOLD} />
      <path className="g-ink g-ink-1" d="M8.5 12.5h7" pathLength={1} />
      <path className="g-ink g-ink-2" d="M8.5 16h4.5" pathLength={1} />
    </>
  );
}

function Folder() {
  return (
    <>
      <path d="M3 17.5V6.5a2 2 0 0 1 2-2h3.6l2 2.5H19a2 2 0 0 1 2 2V10" />
      <path className="g-flap" d="M3 17.5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V12a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2Z" />
    </>
  );
}

function Share() {
  return (
    <>
      <path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
      <g className="g-rise">
        <path d="M12 15V3.5M8 7.5l4-4 4 4" />
      </g>
    </>
  );
}

function Send() {
  return (
    <g className="g-fly">
      <path d="M21 3 10.6 13.4" />
      <path d="M21 3 14.4 21l-3.8-7.6L3 9.6Z" />
    </g>
  );
}

function Alarm() {
  return (
    <>
      <g className="g-shake">
        <circle cx="12" cy="13.5" r="7" />
        <path className="g-hand" d="M12 10.2v3.3l2.2 1.5" />
        <path d="M7 20.2 5.6 21.6M17 20.2l1.4 1.4" />
      </g>
      <path className="g-bell g-bell-l" d="M3.5 6.2 6.6 3.4" />
      <path className="g-bell g-bell-r" d="M20.5 6.2 17.4 3.4" />
    </>
  );
}

function Screen() {
  return (
    <>
      <rect x="2.5" y="3.5" width="19" height="13" rx="2" />
      <path d="M8.5 20.5h7M12 16.5v4" />
      <circle className="g-ripple" cx="10" cy="8.2" r="2.4" strokeWidth="1.2" />
      <path className="g-pointer" d="M10 8.2l5 2-2.1.8-.8 2.1Z" fill="currentColor" strokeWidth="1.1" />
    </>
  );
}

function Skill() {
  return (
    <>
      <path className="g-star" d="M10.5 4.5c.6 4.1 2.4 5.9 6.5 6.5-4.1.6-5.9 2.4-6.5 6.5-.6-4.1-2.4-5.9-6.5-6.5 4.1-.6 5.9-2.4 6.5-6.5Z" />
      <path className="g-spark g-spark-1" d="M18.5 2.8v3.4M16.8 4.5h3.4" />
      <circle className="g-spark g-spark-2" cx="18.2" cy="18.6" r="1" fill="currentColor" stroke="none" />
    </>
  );
}

function Plug() {
  return (
    <>
      <g className="g-plug">
        <path d="M9 2.8v3.7M15 2.8v3.7" />
        <path d="M6.5 6.5h11v3.2a5.5 5.5 0 0 1-11 0Z" />
      </g>
      <path className="g-cable" d="M12 15.2v2.3a3 3 0 0 0 3 3h2.5" />
      <path className="g-zap" d="M5.6 2.6 7 4.2M18.4 2.6 17 4.2M12 .9v1.3" strokeWidth="1.3" />
    </>
  );
}

function Blocks() {
  return (
    <>
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect className="g-hop" x="13.5" y="3.5" width="7" height="7" rx="1.6" />
    </>
  );
}

function Layout() {
  return (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 8.6h18" />
      <rect className="g-pop g-pop-1" x="6" y="11.2" width="5" height="5.8" rx="1" />
      <path className="g-pop g-pop-2" d="M13.8 12h4" />
      <path className="g-pop g-pop-3" d="M13.8 16.2h2.6" />
    </>
  );
}

function ExportDoc() {
  return (
    <>
      <path d={DOC} />
      <path d={FOLD} />
      <g className="g-drop">
        <path d="M12 10.6v6.2M9.4 14.3l2.6 2.6 2.6-2.6" />
      </g>
    </>
  );
}

function Bookmark() {
  return (
    <>
      <path className="g-mark" d="M7 3.5h10a1 1 0 0 1 1 1v16l-6-4-6 4v-16a1 1 0 0 1 1-1Z" />
      <path className="g-mark-fill" d="M8.6 5.6h6.8v10.6L12 14l-3.4 2.2Z" fill="currentColor" stroke="none" />
    </>
  );
}

function Shield() {
  return (
    <>
      <path className="g-shield" d="M12 3l7 3v5.5c0 4.4-2.9 7.6-7 9-4.1-1.4-7-4.6-7-9V6Z" />
      <path className="g-key" d="M12 9.2v5.6M9.2 12h5.6" />
    </>
  );
}

function Box() {
  return (
    <g className="g-bob">
      <path d="M12 3 20 7.5v9L12 21l-8-4.5v-9Z" />
      <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
    </g>
  );
}

function Think() {
  return (
    <>
      <circle className="g-dot g-dot-1" cx="5.5" cy="12" r="1.9" fill="currentColor" stroke="none" />
      <circle className="g-dot g-dot-2" cx="12" cy="12" r="1.9" fill="currentColor" stroke="none" />
      <circle className="g-dot g-dot-3" cx="18.5" cy="12" r="1.9" fill="currentColor" stroke="none" />
    </>
  );
}

function Idea() {
  return (
    <>
      <path d="M9.4 17.6h5.2M10.3 20.6h3.4" />
      <path className="g-bulb" d="M12 3.4a5.6 5.6 0 0 0-3.4 10c.6.5 1 1.2 1 1.9v.2h4.8v-.2c0-.7.4-1.4 1-1.9A5.6 5.6 0 0 0 12 3.4Z" />
      <path className="g-rays" d="M2.6 9.2h1.4M20 9.2h1.4M4.6 3.2l1 1M19.4 3.2l-1 1" strokeWidth="1.3" />
    </>
  );
}

function Moon() {
  return (
    <>
      <path className="g-moon" d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1Z" />
      <path className="g-z g-z-1" d="M15 3.5h2.6L15 6.2h2.6" strokeWidth="1.3" />
    </>
  );
}

function shape(kind: GlyphKind, live: boolean): ReactNode {
  switch (kind) {
    case "fire":
      return <Flame live={live} />;
    case "browser":
      return <Browser />;
    case "terminal":
      return <Terminal />;
    case "read":
      return <Read />;
    case "write":
      return <Write />;
    case "folder":
      return <Folder />;
    case "share":
      return <Share />;
    case "send":
      return <Send />;
    case "alarm":
      return <Alarm />;
    case "screen":
      return <Screen />;
    case "skill":
      return <Skill />;
    case "plug":
      return <Plug />;
    case "blocks":
      return <Blocks />;
    case "layout":
      return <Layout />;
    case "export":
      return <ExportDoc />;
    case "bookmark":
      return <Bookmark />;
    case "shield":
      return <Shield />;
    case "box":
      return <Box />;
    case "think":
      return <Think />;
    case "idea":
      return <Idea />;
    case "moon":
      return <Moon />;
  }
}

export function Glyph({ kind, active, className }: { kind: GlyphKind; active: boolean; className?: string }) {
  const reduced = useReducedMotion();
  const live = active && !reduced;
  return (
    <span className={`glyph${active ? " on" : ""}${className ? ` ${className}` : ""}`} data-kind={kind}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
        {shape(kind, live)}
      </svg>
    </span>
  );
}

export function ToolGlyph({ toolName, active }: { toolName: string; active: boolean }) {
  return <Glyph kind={glyphFor(toolName)} active={active} />;
}
