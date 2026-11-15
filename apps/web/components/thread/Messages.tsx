"use client";

import { memo, useMemo, useState } from "react";
import { renderMarkdown } from "@/lib/markdown";
import { bytes } from "@/lib/format";
import type { FileDTO, JobDTO, MessageDTO, MessagePart, ToolCallPart } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";
import { HtmlCard } from "./HtmlCard";

export type OpenTarget = { kind: "file"; file: FileDTO } | { kind: "html"; title: string; html: string } | { kind: "path"; path: string };

const toolIcon: Record<string, IconName> = {
  shell: "terminal",
  read_file: "file",
  write_file: "edit",
  list_files: "folder",
  share_file: "file",
  web_fetch: "globe",
  web_search: "search",
  browser: "globe",
  render_html: "canvas",
  export_docx: "file",
  remember: "brain",
  schedule_wakeup: "clock",
};

const toolLabel: Record<string, [string, string]> = {
  shell: ["Führt Befehl aus", "Befehl ausgeführt"],
  read_file: ["Liest Datei", "Datei gelesen"],
  write_file: ["Schreibt Datei", "Datei geschrieben"],
  list_files: ["Sieht Dateien an", "Dateien angesehen"],
  share_file: ["Teilt Datei", "Datei geteilt"],
  web_fetch: ["Liest Webseite", "Webseite gelesen"],
  web_search: ["Sucht im Web", "Im Web gesucht"],
  browser: ["Nutzt Browser", "Browser genutzt"],
  render_html: ["Baut Ansicht", "Ansicht erstellt"],
  export_docx: ["Erstellt Word Dokument", "Word Dokument erstellt"],
  remember: ["Merkt sich etwas", "Gemerkt"],
  schedule_wakeup: ["Plant Wake up", "Wake up geplant"],
};

function labelFor(c: ToolCallPart): string {
  const l = toolLabel[c.toolName];
  if (l) return c.status === "running" ? l[0] : l[1];
  const pretty = c.toolName.replace(/^mcp__|^plugin__/, "").replace(/__/g, " · ");
  return c.status === "running" ? `Nutzt ${pretty}` : pretty;
}

function metaFor(c: ToolCallPart): string {
  const i = (c.input ?? {}) as Record<string, unknown>;
  const v = i.command ?? i.url ?? i.query ?? i.path ?? i.filename ?? i.title ?? (i.action ? `${String(i.action)} ${String(i.url ?? i.selector ?? i.text ?? "")}` : "");
  return String(v).split("\n")[0]?.slice(0, 120) ?? "";
}

const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming?: boolean }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  return <div className={`md${streaming ? " caret" : ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
});

function Step({ c }: { c: ToolCallPart }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`step${open ? "" : " closed"}`}>
      <button className="step-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="step-ic"><Icon name={toolIcon[c.toolName] ?? (c.toolName.startsWith("mcp__") ? "plug" : "box")} /></span>
        <span className="step-label">{labelFor(c)}</span>
        <span className="step-meta">{metaFor(c)}</span>
        <span className="step-state">{c.status === "running" ? <span className="spin" /> : c.status === "error" ? <Icon name="x" className="err" /> : <Icon name="check" />}</span>
        <Icon name="chev" className="chev" />
      </button>
      <div className="step-wrap">
        <div className="step-clip">
          <div className="step-detail">
            <span>Werkzeug</span>
            <span className="mono">{c.toolName}</span>
            {c.summary && (<><span>Ergebnis</span><span>{c.summary}</span></>)}
            {c.durationMs !== undefined && (<><span>Dauer</span><span>{(c.durationMs / 1000).toFixed(1)} s</span></>)}
          </div>
          <div className="step-out">{JSON.stringify(c.input, null, 2)}</div>
          {c.output && <div className="step-out">{c.output.length > 6000 ? `${c.output.slice(0, 6000)}\n…` : c.output}</div>}
        </div>
      </div>
    </div>
  );
}

function FileChip({ f, onOpen }: { f: FileDTO; onOpen: (t: OpenTarget) => void }) {
  return (
    <button className="file-chip" onClick={() => onOpen({ kind: "file", file: f })}>
      <Icon name={f.mediaType.startsWith("image/") ? "image" : "file"} />
      <span>
        <span className="file-name">{f.name}</span>
        <span className="file-sub" style={{ display: "block" }}>{bytes(f.size)} · {f.path}</span>
      </span>
      <a className="icon-btn sm" href={`/api/files/${f.id}?download=1`} onClick={(e) => e.stopPropagation()} aria-label="Herunterladen" title="Herunterladen"><Icon name="download" /></a>
    </button>
  );
}

type Group =
  | { type: "user"; m: MessageDTO }
  | { type: "notice"; m: MessageDTO }
  | { type: "reception"; m: MessageDTO }
  | { type: "bot"; jobId: string | null; ms: MessageDTO[] };

function groupMessages(list: MessageDTO[]): Group[] {
  const out: Group[] = [];
  for (const m of list) {
    if (m.role === "user") out.push({ type: "user", m });
    else if (m.kind === "notice") out.push({ type: "notice", m });
    else if (m.kind === "reception") out.push({ type: "reception", m });
    else {
      const last = out[out.length - 1];
      if (last?.type === "bot" && last.jobId === m.jobId) last.ms.push(m);
      else out.push({ type: "bot", jobId: m.jobId, ms: [m] });
    }
  }
  return out;
}

function BotBlock({ ms, job, files, onOpen, streamingId, autoOpen }: { ms: MessageDTO[]; job: JobDTO | null; files: Map<string, FileDTO>; onOpen: (t: OpenTarget) => void; streamingId: string | null; autoOpen: boolean }) {
  const [open, setOpen] = useState(autoOpen);
  const work: Array<{ kind: "thought"; text: string; key: string } | { kind: "step"; c: ToolCallPart; key: string }> = [];
  const body: Array<{ kind: "text"; text: string; key: string; streaming: boolean } | { kind: "html"; part: Extract<MessagePart, { type: "html" }>; key: string }> = [];
  const fileIds: string[] = [];
  ms.forEach((m, mi) => {
    const hasCalls = m.parts.some((p) => p.type === "tool-call");
    const isLast = mi === ms.length - 1;
    m.parts.forEach((p, pi) => {
      const key = `${m.id}-${pi}`;
      if (p.type === "reasoning" && p.text.trim()) work.push({ kind: "thought", text: p.text, key });
      else if (p.type === "tool-call") {
        work.push({ kind: "step", c: p, key });
        for (const id of p.fileIds ?? []) if (!fileIds.includes(id)) fileIds.push(id);
      } else if (p.type === "text" && p.text) {
        if (hasCalls && !isLast) work.push({ kind: "thought", text: p.text, key });
        else body.push({ kind: "text", text: p.text, key, streaming: m.id === streamingId });
      } else if (p.type === "html") body.push({ kind: "html", part: p, key });
    });
  });
  const running = job !== null && ms[0]?.jobId === job.id && (job.status === "running" || job.status === "queued");
  const paused = job !== null && ms[0]?.jobId === job.id && job.status === "paused";
  const runningStep = [...work].reverse().find((w) => w.kind === "step" && w.c.status === "running");
  const steps = work.filter((w) => w.kind === "step").length;
  let label = "Denkt nach";
  if (runningStep && runningStep.kind === "step") label = `${labelFor(runningStep.c)}${metaFor(runningStep.c) ? ` · ${metaFor(runningStep.c)}` : ""}`;
  else if (paused) label = "Pausiert";
  else if (!running) {
    const start = new Date(ms[0]?.createdAt ?? Date.now()).getTime();
    const end = new Date(ms[ms.length - 1]?.createdAt ?? Date.now()).getTime();
    label = steps ? `Gearbeitet · ${steps} ${steps === 1 ? "Schritt" : "Schritte"}${end > start ? ` · ${Math.max(1, Math.round((end - start) / 1000))} s` : ""}` : "Fertig";
  }
  const showWork = work.length > 0 || running;
  return (
    <div className="msg bot">
      <div className="body">
        {showWork && (
          <div className={`work${open ? "" : " closed"}${running ? "" : " done"}${paused ? " paused" : ""}`}>
            <button className="work-head" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span className="work-spin"><span className="spin" /></span>
              <span className="work-label" key={label}>{label}</span>
              <Icon name="chev" className="chev" />
            </button>
            <div className="work-wrap">
              <div className="work-list">
                {work.map((w) => (w.kind === "thought" ? <div className="thought" key={w.key}>{w.text}</div> : <Step key={w.key} c={w.c} />))}
              </div>
            </div>
          </div>
        )}
        {body.map((b) =>
          b.kind === "text" ? <Markdown key={b.key} text={b.text} streaming={b.streaming} /> : <HtmlCard key={b.key} title={b.part.title} html={b.part.html} onOpen={() => onOpen({ kind: "html", title: b.part.title, html: b.part.html })} />,
        )}
        {fileIds.length > 0 && (
          <div className="files-row">
            {fileIds.map((id) => {
              const f = files.get(id);
              return f ? <FileChip key={id} f={f} onOpen={onOpen} /> : null;
            })}
          </div>
        )}
      </div>
      {body.some((b) => b.kind === "text") && (
        <div className="actions">
          <button
            className="icon-btn sm"
            title="Kopieren"
            aria-label="Kopieren"
            onClick={() => void navigator.clipboard?.writeText(body.filter((b) => b.kind === "text").map((b) => (b.kind === "text" ? b.text : "")).join("\n\n"))}
          >
            <Icon name="copy" />
          </button>
        </div>
      )}
    </div>
  );
}

const noticeIcon: Record<string, IconName> = {
  checkpoint: "check",
  paused: "pause",
  resumed: "play",
  cancelled: "stop",
  budget: "alert",
  error: "alert",
  steering: "chat",
  done: "check",
  wake: "clock",
  trigger: "clock",
};

export function MessageList({ messages, job, files, onOpen, streamingId, autoOpen }: { messages: MessageDTO[]; job: JobDTO | null; files: Map<string, FileDTO>; onOpen: (t: OpenTarget) => void; streamingId: string | null; autoOpen: boolean }) {
  const groups = useMemo(() => groupMessages(messages), [messages]);
  return (
    <>
      {groups.map((g) => {
        if (g.type === "user") {
          const text = g.m.parts.filter((p) => p.type === "text").map((p) => (p.type === "text" ? p.text : "")).join("\n");
          const atts = g.m.parts.filter((p): p is Extract<MessagePart, { type: "file" }> => p.type === "file");
          const tag = g.m.kind === "steering" ? "Während der Arbeit" : g.m.kind === "trigger" ? "Automatisch" : g.m.kind === "workflow-step" ? "Workflow" : null;
          return (
            <div className="msg user" key={g.m.id}>
              {tag && <div className="tag-line">{tag}</div>}
              {atts.length > 0 && (
                <div className="att-list">
                  {atts.map((a) => (
                    <button className="att ro" key={a.fileId} onClick={() => { const f = files.get(a.fileId); if (f) onOpen({ kind: "file", file: f }); }}>
                      <Icon name={a.mediaType.startsWith("image/") ? "image" : "file"} />{a.name}
                    </button>
                  ))}
                </div>
              )}
              {text && <div className={`bubble${g.m.kind === "steering" ? " steer" : ""}`}>{g.m.kind === "workflow-step" ? text.split("\n\n")[0] : text}</div>}
            </div>
          );
        }
        if (g.type === "notice") {
          const p = g.m.parts[0];
          if (!p || p.type !== "notice") return null;
          const cls = p.kind === "error" ? " err" : p.kind === "paused" || p.kind === "budget" ? " warn" : p.kind === "resumed" ? " ok" : "";
          return <div className={`notice${cls}`} key={g.m.id}><Icon name={noticeIcon[p.kind] ?? "check"} />{p.text}</div>;
        }
        if (g.type === "reception") {
          const text = g.m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
          return (
            <div className="reception" key={g.m.id}>
              <small>Empfang</small>
              <span className={g.m.id === streamingId ? "caret" : ""}>{text}</span>
            </div>
          );
        }
        return <BotBlock key={g.ms[0]?.id} ms={g.ms} job={job} files={files} onOpen={onOpen} streamingId={streamingId} autoOpen={autoOpen} />;
      })}
    </>
  );
}
