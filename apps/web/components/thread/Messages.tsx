"use client";

import Link from "next/link";
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StreamText } from "./StreamText";
import { bytes } from "@/lib/format";
import { onCodeClick, renderMarkdown } from "@/lib/markdown";
import { renderDiagrams } from "@/lib/diagrams";
import type { FileDTO, JobDTO, MessageDTO, MessagePart, NoticePart, ToolCallPart } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";
import { Bot, type BotMood } from "../auth/Bot";
import { TakeoverDialog } from "./Takeover";
import { BrandMark } from "../BrandMark";
import { BotAvatar } from "../BotAvatar";
import { botVars } from "@/lib/bibu";
import type { BotDTO } from "@/lib/types";
import { Dialog, Menu, useContextMenu, type MenuItem } from "../ui";
import { del, patch, post } from "@/lib/api";
import { REACTIONS } from "@bibu/shared";
import { HtmlCard } from "./HtmlCard";
import { Glyph, ToolGlyph } from "./ToolGlyph";
import { buildPieces, fmtDuration, groupMessages, plain, type Seg, type SteerPiece, type Thought, type WorkItem } from "@/lib/timeline";

export type OpenTarget = { kind: "file"; file: FileDTO } | { kind: "html"; title: string; html: string } | { kind: "path"; path: string };

const toolLabel: Record<string, [string, string]> = {
  shell: ["Führt Befehl aus", "Befehl ausgeführt"],
  read_file: ["Liest Datei", "Datei gelesen"],
  write_file: ["Schreibt Datei", "Datei geschrieben"],
  list_files: ["Sieht Dateien an", "Dateien angesehen"],
  share_file: ["Teilt Datei", "Datei geteilt"],
  web_fetch: ["Firecrawl liest Webseite", "Webseite gelesen"],
  web_search: ["Firecrawl sucht im Web", "Im Web gesucht"],
  browser: ["Nutzt Browser", "Browser genutzt"],
  screen: ["Bedient den Bildschirm", "Bildschirm bedient"],
  send_email: ["Bereitet Mail vor", "Mail vorbereitet"],
  request_mode: ["Fragt nach mehr Rechten", "Mehr Rechte angefragt"],
  use_skill: ["Lädt Skill", "Skill geladen"],
  read_skill_file: ["Liest Skill Datei", "Skill Datei gelesen"],
  render_html: ["Baut Ansicht", "Ansicht erstellt"],
  export_docx: ["Erstellt Word Dokument", "Word Dokument erstellt"],
  list_bots: ["Schaut nach den Bots", "Bots angesehen"],
  message_bot: ["Schreibt einem Bot", "Bot beauftragt"],
  update_bot: ["Ändert sein Profil", "Profil geändert"],
  create_thread: ["Legt Thread an", "Thread angelegt"],
  remember: ["Merkt sich etwas", "Gemerkt"],
  schedule_wakeup: ["Plant Wake up", "Wake up geplant"],
};

function prettyTool(name: string): string {
  return name
    .replace(/^mcp__|^plugin__/, "")
    .split("__")
    .map((s) => s.replace(/[_-]+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
}

function labelFor(c: ToolCallPart): string {
  const l = toolLabel[c.toolName];
  if (l) return c.status === "running" ? l[0] : l[1];
  const pretty = prettyTool(c.toolName);
  return c.status === "running" ? `Nutzt ${pretty}` : pretty.charAt(0).toUpperCase() + pretty.slice(1);
}

function metaFor(c: ToolCallPart): string {
  const i = (c.input ?? {}) as Record<string, unknown>;
  const v = i.command ?? i.url ?? i.query ?? i.path ?? i.filename ?? i.title ?? i.name ?? (i.action ? `${String(i.action)} ${String(i.url ?? i.selector ?? i.text ?? "")}` : "");
  return String(v).split("\n")[0]?.slice(0, 120) ?? "";
}

export const Markdown = memo(function Markdown({ text, className }: { text: string; className: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => void renderDiagrams(ref.current), [html]);
  return <div ref={ref} className={className} onClick={onCodeClick} dangerouslySetInnerHTML={{ __html: html }} />;
});

function ThoughtRow({ t, live }: { t: Thought; live: boolean }) {
  const [open, setOpen] = useState(false);
  const expandable = t.body.length > 0;
  return (
    <div className={`step think${open ? "" : " closed"}${live ? " live" : ""}`}>
      <button className="step-head" aria-expanded={expandable ? open : undefined} disabled={!expandable} onClick={() => setOpen(!open)}>
        <span className="step-ic"><Glyph kind="idea" active={live} /></span>
        <span className="step-label">{t.title}</span>
        <span className="step-meta prose">{open ? "" : plain(t.body)}</span>
        {expandable && <Icon name="chev" className="chev" />}
      </button>
      {expandable && (
        <div className="step-wrap">
          <div className="step-clip">
            <Markdown className="thought-body md-in" text={t.body} />
          </div>
        </div>
      )}
    </div>
  );
}

function inputValue(v: unknown): string {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 400 ? `${s.slice(0, 400)} …` : s;
}

function Step({ c }: { c: ToolCallPart }) {
  const [open, setOpen] = useState(false);
  const input = c.input && typeof c.input === "object" && !Array.isArray(c.input) ? Object.entries(c.input as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null && v !== "") : [];
  const failed = c.status === "error" || c.isError === true;
  return (
    <div className={`step${open ? "" : " closed"}${failed ? " failed" : ""}`}>
      <button className="step-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="step-ic"><ToolGlyph toolName={c.toolName} active={c.status === "running"} /></span>
        <span className="step-label">{labelFor(c)}</span>
        <span className="step-meta">{metaFor(c)}</span>
        <span className="step-state">
          {c.status === "running" ? null : c.status === "waiting" ? <Icon name="shield" className="wait" /> : c.status === "pending" ? <Icon name="clock" className="wait" /> : failed ? <Icon name="x" className="err" /> : null}
        </span>
        <Icon name="chev" className="chev" />
      </button>
      <div className="step-wrap">
        <div className="step-clip">
          <div className="step-detail">
            <span>Werkzeug</span>
            <span className="mono">{c.toolName}</span>
            {input.slice(0, 8).map(([k, v]) => (
              <Fragment key={k}>
                <span>{k}</span>
                <span className="mono">{inputValue(v)}</span>
              </Fragment>
            ))}
            {c.summary && (<><span>Ergebnis</span><span>{c.summary}</span></>)}
            {c.durationMs !== undefined && (<><span>Dauer</span><span>{fmtDuration(c.durationMs)}</span></>)}
          </div>
          {c.output && <pre className="step-out">{c.output.length > 6000 ? `${c.output.slice(0, 6000)}\n…` : c.output}</pre>}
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

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function LiveBrowser({ c, live, onShow }: { c: ToolCallPart; live: boolean; onShow: () => void }) {
  const input = (c.input ?? {}) as { url?: string };
  const url = c.preview?.url ?? input.url ?? "";
  return (
    <div className="live in">
      <div className="live-clip">
        <div className="live-box">
          <div className="live-bar">
            <span className="live-dots"><i /><i /><i /></span>
            <span className="live-url">{url || "Browser startet"}</span>
            <span className={`live-badge${live ? "" : " ended"}`}><i />{live ? "Live" : "Beendet"}</span>
            <button className="icon-btn sm live-open" onClick={onShow} aria-label="In der Seitenleiste öffnen" title="In der Seitenleiste öffnen"><Icon name="panel" /></button>
          </div>
          <div className="live-screen">
            {c.preview?.fileId ? (
              <img className="shot blurin" key={c.preview.fileId} src={`/api/files/${c.preview.fileId}`} alt={c.preview.title} />
            ) : (
              <div className="live-page"><div className="skel"><i style={{ width: "55%" }} /><i style={{ width: "80%" }} /><i style={{ width: "68%" }} /></div></div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

type Live = { state: "running" | "paused" | "waiting"; since: string | null } | null;

/** What the working Bot does right now, for the status above the chat bar. */
export function workStatus(ms: MessageDTO[], job: JobDTO): { text: string; glyph: ReactNode } {
  const segs = buildPieces(ms).filter((p): p is Seg => p.kind === "seg");
  const work = segs[segs.length - 1]?.work ?? [];
  const last = segs[segs.length - 1];
  if (job.status === "running" && last && last.body.length && !work.some((w) => w.kind === "step" && w.c.status === "running") && ms[ms.length - 1]?.parts.some((p) => p.type === "text"))
    return { text: "schreibt", glyph: <Glyph key="think" kind="think" active /> };
  return liveLabel(work, { state: job.status === "paused" ? "paused" : job.status === "waiting" ? "waiting" : "running", since: job.startedAt });
}

function liveLabel(work: WorkItem[], live: NonNullable<Live>): { text: string; glyph: ReactNode } {
  if (live.state === "waiting") return { text: "Wartet auf deine Freigabe", glyph: <Icon name="shield" className="wait" /> };
  if (live.state === "paused") return { text: "Pausiert", glyph: <Icon name="pause" /> };
  const running = [...work].reverse().find((w): w is Extract<WorkItem, { kind: "step" }> => w.kind === "step" && w.c.status === "running");
  if (running) {
    const meta = metaFor(running.c);
    return { text: `${labelFor(running.c)}${meta ? ` · ${meta}` : ""}`, glyph: <ToolGlyph key={running.c.toolName} toolName={running.c.toolName} active /> };
  }
  const last = work[work.length - 1];
  if (last?.kind === "thought") return { text: last.t.title, glyph: <Glyph key="idea" kind="idea" active /> };
  return { text: "Denkt nach", glyph: <Glyph key="think" kind="think" active /> };
}

type SegProps = {
  seg: Seg;
  live: Live;
  doneLabel: string;
  byId: Map<string, MessageDTO>;
  threadId: string;
  bots: BotDTO[];
  files: Map<string, FileDTO>;
  onOpen: (t: OpenTarget) => void;
  streamingId: string | null;
  autoOpen: boolean;
  onShowBrowser: () => void;
};

function SegView({ seg, live, files, onOpen, streamingId, onShowBrowser, byId, threadId, bots }: SegProps) {
  // The work itself is not shown in the chat: right click a message for the work log.
  const browserCalls = seg.work.filter((w): w is Extract<WorkItem, { kind: "step" }> => w.kind === "step" && w.c.toolName === "browser" && (w.c.input as { action?: string } | null)?.action !== "close");
  const lastBrowser = live ? browserCalls[browserCalls.length - 1] : undefined;
  return (
    <>
      {lastBrowser && <LiveBrowser c={lastBrowser.c} live={live?.state === "running"} onShow={onShowBrowser} />}
      {seg.body.map((b) =>
        b.kind === "text" ? (
          <Reactable key={b.key} m={byId.get(b.messageId) ?? null} threadId={threadId} bots={bots} bar>
            <div className="bot-bubble">
              <StreamText text={b.text} streaming={b.messageId === streamingId} />
            </div>
          </Reactable>
        ) : <HtmlCard key={b.key} title={b.part.title} html={b.part.html} onOpen={() => onOpen({ kind: "html", title: b.part.title, html: b.part.html })} />,
      )}
      {seg.fileIds.length > 0 && (
        <div className="files-row">
          {seg.fileIds.map((id) => {
            const f = files.get(id);
            return f ? <FileChip key={id} f={f} onOpen={onOpen} /> : null;
          })}
        </div>
      )}
    </>
  );
}

function UserParts({ m, files, onOpen, className }: { m: MessageDTO; files: Map<string, FileDTO>; onOpen: (t: OpenTarget) => void; className?: string }) {
  const text = m.parts.filter((p) => p.type === "text").map((p) => (p.type === "text" ? p.text : "")).join("\n");
  const atts = m.parts.filter((p): p is Extract<MessagePart, { type: "file" }> => p.type === "file");
  return (
    <>
      {atts.length > 0 && (
        <div className="att-list">
          {atts.map((a) => (
            <button className="att ro" key={a.fileId} onClick={() => { const f = files.get(a.fileId); if (f) onOpen({ kind: "file", file: f }); }}>
              <Icon name={a.mediaType.startsWith("image/") ? "image" : "file"} />{a.name}
            </button>
          ))}
        </div>
      )}
      {text && <div className={`bubble${className ? ` ${className}` : ""}`}>{m.kind === "workflow-step" ? text.split("\n\n")[0] : text}</div>}
    </>
  );
}

function SteerView({ p, pending, files, onOpen, streamingId, threadId, bot }: { p: SteerPiece; pending: boolean; files: Map<string, FileDTO>; onOpen: (t: OpenTarget) => void; streamingId: string | null; threadId: string; bot: BotDTO | null }) {
  const queued = bot?.busyMode === "queue";
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const text = p.m.parts.map((x) => (x.type === "text" ? x.text : "")).join("\n");
  const call = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="steer">
      <div className="steer-msg">
        {editing !== null ? (
          <div className="queue-edit">
            <textarea className="fld area" value={editing} autoFocus onChange={(e) => setEditing(e.target.value)} />
            <div className="row-gap">
              <button className="btn sm" onClick={() => setEditing(null)}>Abbrechen</button>
              <button className="btn solid sm" disabled={!editing.trim()} onClick={() => void call(async () => { await patch(`/threads/${threadId}/queue/${p.m.id}`, { text: editing }); setEditing(null); })}>Speichern</button>
            </div>
          </div>
        ) : (
          <UserParts m={p.m} files={files} onOpen={onOpen} />
        )}
        <div className={`steer-state${pending ? " pending" : ""}`}>
          {pending ? <><i className="steer-dot" />{queued ? `Wartet, bis ${bot?.name ?? "der Bot"} fertig ist` : `Liest ${bot?.name ?? "der Bot"} beim nächsten Schritt`}</> : <><Icon name="check" />Während der Arbeit übernommen</>}
          {pending && editing === null && (
            <span className="queue-acts">
              <button onClick={() => setEditing(text)} title="Ändern">Ändern</button>
              {queued && <button onClick={() => void call(() => patch(`/threads/${threadId}/queue/${p.m.id}`, { now: true }))} title="Beim nächsten Schritt lesen">Jetzt</button>}
              <button onClick={() => void call(() => del(`/threads/${threadId}/queue/${p.m.id}`))} title="Zurücknehmen">Löschen</button>
            </span>
          )}
        </div>
        {error && <div className="errline">{error}</div>}
      </div>
      {p.reply && <Reply m={p.reply} streamingId={streamingId} />}
    </div>
  );
}

function Reply({ m, streamingId }: { m: MessageDTO; streamingId: string | null }) {
  const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  if (!text.trim()) return null;
  return (
    <div className="steer-reply">
      <Icon name="chat" />
      <StreamText text={text} streaming={m.id === streamingId} />
    </div>
  );
}

const noticeIcon: Partial<Record<NoticePart["kind"], IconName>> = {
  checkpoint: "flow",
  paused: "pause",
  resumed: "play",
  cancelled: "stop",
  budget: "alert",
  error: "alert",
  steering: "chat",
  done: "check",
  wake: "clock",
  trigger: "clock",
  takeover: "globe",
};

function TakeoverCard({ part, threadId }: { part: NoticePart; threadId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tk-card">
      <span className="tk-card-ic"><Icon name="globe" /></span>
      <span className="tk-card-t">
        <b>Browser übernehmen</b>
        <span>{part.text}</span>
      </span>
      <button className="btn solid sm" onClick={() => setOpen(true)}>Übernehmen</button>
      <TakeoverDialog threadId={threadId} open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

function NoticeRow({ part, bots = [], threadId }: { part: NoticePart; bots?: BotDTO[]; threadId?: string }) {
  if (part.kind === "takeover" && threadId) return <TakeoverCard part={part} threadId={threadId} />;
  if (part.kind === "botmsg") {
    const from = bots.find((b) => b.id === part.from) ?? null;
    const to = bots.find((b) => b.id === part.to) ?? null;
    return (
      <Link className="botmsg-card" href={part.threadId ? `/t/${part.threadId}` : "#"} style={botVars(to)}>
        <span className="botmsg-who">
          <BotAvatar bot={from} size={18} />
          <Icon name="chev" className="botmsg-arrow" />
          <BotAvatar bot={to} size={18} />
          <b>{from?.name ?? "Bot"} an {to?.name ?? "Bot"}</b>
        </span>
        <span className="botmsg-text">{part.text}</span>
      </Link>
    );
  }
  if (part.kind === "thread" && part.threadId)
    return (
      <Link className="thread-card" href={`/t/${part.threadId}`}>
        <span className="thread-card-mark">#</span>
        <span className="thread-card-t">
          <span className="thread-card-k">Neuer Chat</span>
          <b>{part.text}</b>
        </span>
        <Icon name="chev" className="thread-card-go" />
      </Link>
    );
  const cls = part.kind === "error" ? " err" : part.kind === "paused" || part.kind === "budget" ? " warn" : part.kind === "resumed" ? " ok" : "";
  return <div className={`notice${cls}`}><Icon name={noticeIcon[part.kind] ?? "check"} />{part.text}</div>;
}

type JobProps = {
  jobId: string | null;
  ms: MessageDTO[];
  job: JobDTO | null;
  files: Map<string, FileDTO>;
  onOpen: (t: OpenTarget) => void;
  streamingId: string | null;
  autoOpen: boolean;
  threadId: string;
  onRetry: (() => void) | null;
  onShowBrowser: () => void;
  bots: BotDTO[];
  group: boolean;
  allText?: boolean;
};

const TOOL_MOOD: Record<string, BotMood> = {
  web_search: "search",
  web_fetch: "search",
  read_file: "read",
  list_files: "read",
  use_skill: "read",
  read_skill_file: "read",
  write_file: "write",
  share_file: "write",
  render_html: "write",
  export_docx: "write",
  send_email: "write",
  remember: "write",
  schedule_wakeup: "write",
  shell: "shell",
  browser: "browse",
  screen: "browse",
  request_mode: "wait",
  list_bots: "read",
  message_bot: "write",
  update_bot: "write",
  create_thread: "write",
};

/** What Bibu should be doing next to a running answer, from the newest part of it. */
export function botMood(ms: MessageDTO[], job: JobDTO | null, streamingId: string | null): BotMood {
  if (job?.status === "waiting") return "wait";
  const last = ms[ms.length - 1];
  for (const part of [...(last?.parts ?? [])].reverse()) {
    if (part.type === "tool-call") {
      if (part.status === "waiting" || part.status === "pending") return "wait";
      if (part.status === "running") return TOOL_MOOD[part.toolName] ?? "busy";
      break;
    }
    if (part.type === "text") return last?.id === streamingId ? "talk" : "busy";
    if (part.type === "reasoning") return "busy";
  }
  return "busy";
}

/** Bibu next to an answer: animated by what it does while the job runs, a short cheer when it
 *  finishes, then the calm logo mark. */
function AnswerMark({ active, mood, bot }: { active: boolean; mood: BotMood; bot: BotDTO | null }) {
  const [cheer, setCheer] = useState(false);
  const was = useRef(active);
  useEffect(() => {
    if (was.current && !active) {
      setCheer(true);
      const t = setTimeout(() => setCheer(false), 1700);
      was.current = active;
      return () => clearTimeout(t);
    }
    was.current = active;
  }, [active]);
  return (
    <div className="bot-mark" aria-hidden="true">
      {active || cheer ? <Bot size={34} eyes={bot?.eyes} shape={bot?.shape} accessory={bot?.accessory} mood={active ? mood : "success"} /> : <BrandMark size={28} eyes={bot?.eyes} shape={bot?.shape} accessory={bot?.accessory} />}
    </div>
  );
}

function JobBlock({ jobId, ms, job, files, onOpen, streamingId, autoOpen, threadId, onRetry, onShowBrowser, bots, group, allText }: JobProps) {
  const own = job !== null && jobId !== null && job.id === jobId ? job : null;
  const botId = ms.find((m) => m.role === "assistant" && m.botId)?.botId ?? own?.botId ?? null;
  const bot = botId ? (bots.find((b) => b.id === botId) ?? null) : null;
  const active = own !== null && (own.status === "running" || own.status === "queued" || own.status === "paused" || own.status === "waiting");
  const live: Live = active && own ? { state: own.status === "paused" ? "paused" : own.status === "waiting" ? "waiting" : "running", since: own.startedAt } : null;
  const pieces = useMemo(() => buildPieces(ms, allText), [ms, allText]);
  const segs = pieces.filter((p): p is Seg => p.kind === "seg");
  const lastSeg = segs[segs.length - 1] ?? null;
  // Nothing to show yet while the Bot starts: the status above the chat bar says it works.
  // Only what the chat should show: messages, files, notices, a live browser. Work alone (or a
  // reaction) leaves no trace here; right click a message for the work log.
  const visible = pieces.some((p) => p.kind !== "seg" || p.body.length > 0 || p.fileIds.length > 0 || (active && p.work.some((w) => w.kind === "step" && w.c.toolName === "browser")));
  const lastMessageAt = ms[ms.length - 1]?.createdAt ?? null;
  const doneLabel = (s: Seg): string => {
    const isLast = s === lastSeg;
    const end = s.end ?? (isLast ? (own?.finishedAt ?? lastMessageAt) : null) ?? s.start;
    const dur = fmtDuration(new Date(end).getTime() - new Date(s.start).getTime());
    const steps = s.work.filter((w) => w.kind === "step").length;
    if (isLast && own?.status === "cancelled") return `Abgebrochen nach ${dur}`;
    if (isLast && own?.status === "failed") return `Fehlgeschlagen nach ${dur}`;
    return `Gearbeitet für ${dur}${steps ? ` · ${steps} ${steps === 1 ? "Schritt" : "Schritte"}` : ""}`;
  };
  const textAll = segs
    .flatMap((s) => s.body)
    .map((b) => (b.kind === "text" ? b.text : ""))
    .filter(Boolean)
    .join("\n\n");
  const exportDocx = async () => {
    const res = await fetch(`/api/threads/${threadId}/export-docx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: textAll }) });
    if (!res.ok) return;
    const disp = res.headers.get("content-disposition") ?? "";
    const name = disp.includes("UTF-8''") ? decodeURIComponent(disp.split("UTF-8''")[1] ?? "") : "Antwort.docx";
    download(name || "Antwort.docx", await res.blob());
  };
  const byId = useMemo(() => new Map(ms.map((m) => [m.id, m])), [ms]);
  const segProps = { files, onOpen, streamingId, autoOpen, onShowBrowser, byId, threadId, bots };
  const ctx = useContextMenu();
  const [log, setLog] = useState(false);
  const menu: MenuItem[] = [
    { label: "Arbeitsprotokoll anzeigen", icon: "flow", onClick: () => setLog(true) },
    ...(textAll ? [{ label: "Kopieren", icon: "copy" as const, onClick: () => void navigator.clipboard?.writeText(textAll) }] : []),
    ...(textAll ? [{ label: "Als Word exportieren", icon: "file" as const, onClick: () => void exportDocx() }] : []),
  ];
  if (!visible) return null;
  return (
    <div className={`msg bot${active ? " active" : ""}${group ? " grp" : ""}`} style={botVars(bot)} onContextMenu={(e) => ctx.open(e, menu)}>
      {/* The Bot next to each answer; while the job runs it thinks along. */}
      <AnswerMark active={active} bot={bot} mood={botMood(ms, own, streamingId)} />
      <div className="body">
        {group && bot && <div className="bot-name">{bot.name}</div>}
        {pieces.map((p) =>
          p.kind === "seg" ? (
            <SegView key={p.key} seg={p} live={p === lastSeg ? live : null} doneLabel={doneLabel(p)} {...segProps} />
          ) : p.kind === "steer" ? (
            <SteerView key={p.key} p={p} pending={active && !p.read} files={files} onOpen={onOpen} streamingId={streamingId} threadId={threadId} bot={bot} />
          ) : p.kind === "reply" ? (
            <Reply key={p.key} m={p.m} streamingId={streamingId} />
          ) : (
            <NoticeRow key={p.key} part={p.part} bots={bots} threadId={threadId} />
          ),
        )}
      </div>
      {textAll && !active && (
        <div className="actions">
          <button className="icon-btn sm" title="Kopieren" aria-label="Kopieren" onClick={() => void navigator.clipboard?.writeText(textAll)}>
            <Icon name="copy" />
          </button>
          <Menu
            dir="up"
            items={[
              { heading: "Exportieren als" },
              { label: "Word (.docx)", icon: "file", onClick: () => void exportDocx() },
              { label: "Markdown (.md)", icon: "file", onClick: () => download("Antwort.md", new Blob([textAll], { type: "text/markdown" })) },
            ]}
            trigger={({ onClick }) => <button className="icon-btn sm" title="Exportieren" aria-label="Exportieren" onClick={onClick}><Icon name="download" /></button>}
          />
          {onRetry && (
            <button className="icon-btn sm" title="Neu generieren" aria-label="Neu generieren" onClick={onRetry}>
              <Icon name="retry" />
            </button>
          )}
        </div>
      )}
      {ctx.node}
      <WorkLogDialog ms={log ? ms : null} job={own} bot={bot} onClose={() => setLog(false)} />
    </div>
  );
}

/** Emoji reactions on a message: chips below it, and (bar) a row to react on hover. */
function Reactable({ m, threadId, bots, bar = false, children }: { m: MessageDTO | null; threadId: string; bots: BotDTO[]; bar?: boolean; children: ReactNode }) {
  const list = m?.reactions ?? [];
  const react = (emoji: string) => m && void post(`/threads/${threadId}/messages/${m.id}/react`, { emoji }).catch(() => undefined);
  const groups = REACTIONS_ORDER(list);
  const who = (by: string) => (by === "user" ? "Du" : (bots.find((b) => b.id === by)?.name ?? "Bot"));
  return (
    <div className="reactable">
      {children}
      {bar && m && (
        <div className="react-bar" role="toolbar" aria-label="Reagieren">
          {REACTIONS.map((e) => (
            <button key={e} className={list.some((r) => r.by === "user" && r.emoji === e) ? "on" : ""} onClick={() => react(e)} aria-label={`Mit ${e} reagieren`}>
              {e}
            </button>
          ))}
        </div>
      )}
      {groups.length > 0 && (
        <div className="reacts">
          {groups.map(([emoji, by]) => (
            <button key={emoji} className={`react-chip${by.includes("user") ? " mine" : ""}`} onClick={() => react(emoji)} title={by.map(who).join(", ")}>
              <span>{emoji}</span>
              {by.filter((x) => x !== "user").slice(0, 3).map((id) => (
                <BotAvatar key={id} bot={bots.find((b) => b.id === id) ?? null} size={14} />
              ))}
              {by.length > 1 && <b>{by.length}</b>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function REACTIONS_ORDER(list: Array<{ emoji: string; by: string }>): Array<[string, string[]]> {
  const map = new Map<string, string[]>();
  for (const r of list) map.set(r.emoji, [...(map.get(r.emoji) ?? []), r.by]);
  return [...map.entries()];
}

/** Everything a Bot did for one answer: thoughts, tool calls, notes. Opened by right click. */
function WorkLogDialog({ ms, job, bot, onClose }: { ms: MessageDTO[] | null; job: JobDTO | null; bot: BotDTO | null; onClose: () => void }) {
  const pieces = ms ? buildPieces(ms) : [];
  const work = pieces.flatMap((p) => (p.kind === "seg" ? p.work : []));
  const steps = work.filter((w) => w.kind === "step").length;
  const start = ms?.[0]?.createdAt;
  const end = (job?.finishedAt ?? ms?.[ms.length - 1]?.createdAt) || start;
  return (
    <Dialog open={ms !== null} onClose={onClose} width={640} tall title={<span className="wl-title"><BotAvatar bot={bot} size={22} />Arbeitsprotokoll{bot ? ` von ${bot.name}` : ""}</span>}>
      <div className="dlg-body wl-body">
        <div className="wl-meta">
          {start && end ? `${fmtDuration(new Date(end).getTime() - new Date(start).getTime())} · ` : ""}
          {steps === 1 ? "1 Schritt" : `${steps} Schritte`}
        </div>
        {work.length === 0 ? (
          <p className="muted">Bei dieser Nachricht gab es keine Arbeitsschritte.</p>
        ) : (
          <div className="work-list wl-list">
            {work.map((w) =>
              w.kind === "thought" ? (
                <ThoughtRow key={w.key} t={w.t} live={false} />
              ) : w.kind === "step" ? (
                <Step key={w.key} c={w.c} />
              ) : (
                <div className="work-note" key={w.key}><Icon name={noticeIcon[w.part.kind] ?? "check"} />{w.part.text}</div>
              ),
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** A message another Bot sent (message_bot), or its answer coming back. */
function BotNote({ m, bot, files, onOpen }: { m: MessageDTO; bot: BotDTO | null; files: Map<string, FileDTO>; onOpen: (t: OpenTarget) => void }) {
  const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n").trim();
  return (
    <div className="msg botnote" style={botVars(bot)}>
      <BotAvatar bot={bot} size={22} />
      <div className="botnote-body">
        <div className="botnote-head">
          <b>{bot?.name ?? "Ein Bot"}</b> schreibt
        </div>
        {text && <Markdown text={text} className="md" />}
        <UserParts m={{ ...m, parts: m.parts.filter((p) => p.type === "file") }} files={files} onOpen={onOpen} />
      </div>
    </div>
  );
}

/** Older messages were summarized for the model; the user still sees them above. */
function SummaryRow({ m }: { m: MessageDTO }) {
  const [open, setOpen] = useState(false);
  const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
  return (
    <div className={`summary-row${open ? " open" : ""}`}>
      <button className="summary-line" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="brain" />
        <span>Ältere Nachrichten zusammengefasst</span>
        <Icon name="chev" />
      </button>
      {open && (
        <div className="summary-body">
          <Markdown text={text} className="md" />
        </div>
      )}
    </div>
  );
}

export function MessageList({
  typing = [],
  bots,
  group,
  allText = false,
  messages,
  job,
  files,
  onOpen,
  streamingId,
  autoOpen,
  threadId,
  onRetry,
  onShowBrowser,
}: {
  /** Bots that work right now: each shows a typing bubble at the end. */
  typing?: BotDTO[];
  bots: BotDTO[];
  group: boolean;
  /** Show all text of the work (a subagent's run). */
  allText?: boolean;
  messages: MessageDTO[];
  job: JobDTO | null;
  files: Map<string, FileDTO>;
  onOpen: (t: OpenTarget) => void;
  streamingId: string | null;
  autoOpen: boolean;
  threadId: string;
  onRetry: (text: string) => void;
  onShowBrowser: () => void;
}) {
  const groups = useMemo(() => groupMessages(messages), [messages]);
  const lastJob = groups.reduce((acc, g, i) => (g.type === "job" ? i : acc), -1);
  const lastUser = [...messages].reverse().find((m) => m.role === "user" && m.kind !== "steering");
  const lastUserText = lastUser ? lastUser.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim() : "";
  const busy = job !== null && (job.status === "running" || job.status === "queued" || job.status === "paused" || job.status === "waiting");
  const shared = { job, files, onOpen, streamingId, autoOpen: autoOpen || allText, threadId, onShowBrowser, bots, group, allText };
  const at = (g: (typeof groups)[number] | undefined, last = false): string | null => (!g ? null : g.type === "job" ? (last ? g.ms[g.ms.length - 1] : g.ms[0])?.createdAt ?? null : g.m.createdAt);
  return (
    <>
      {groups.map((g, gi) => {
        // A quiet date line where the chat continues after a while, like a messenger.
        const start = at(g);
        const before = at(groups[gi - 1], true);
        const sep = start && (!before || new Date(start).getTime() - new Date(before).getTime() > 45 * 60_000) ? <DaySep key={`d-${start}`} at={start} /> : null;
        const node = renderGroup(g, gi);
        return sep ? [sep, node] : node;
      })}
      {typing.map((b) => (
        <div key={`typing-${b.id}`} className={`msg bot typing${group ? " grp" : ""}`} style={botVars(b)}>
          <div className="bot-mark" aria-hidden="true">
            <Bot size={34} eyes={b.eyes} shape={b.shape} accessory={b.accessory} mood="busy" />
          </div>
          <div className="body">
            {group && <div className="bot-name">{b.name}</div>}
            <div className="bot-bubble typing-bubble" aria-label={`${b.name} schreibt`}>
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      ))}
    </>
  );

  function renderGroup(g: (typeof groups)[number], gi: number) {
        if (g.type === "user" && g.m.kind === "summary") return <SummaryRow key={g.m.id} m={g.m} />;
        if (g.type === "user" && g.m.kind === "bot") return <BotNote key={g.m.id} m={g.m} bot={bots.find((b) => b.id === g.m.botId) ?? null} files={files} onOpen={onOpen} />;
        if (g.type === "user") {
          const tag = g.m.kind === "trigger" ? "Automatisch" : g.m.kind === "workflow-step" ? "Workflow" : null;
          return (
            <div className="msg user" key={g.m.id}>
              {tag && <div className="tag-line">{tag}</div>}
              <Reactable m={g.m} threadId={threadId} bots={bots}>
                <UserParts m={g.m} files={files} onOpen={onOpen} />
              </Reactable>
            </div>
          );
        }
        if (g.type === "notice") {
          const p = g.m.parts[0];
          return p && p.type === "notice" ? <NoticeRow key={g.m.id} part={p} bots={bots} threadId={threadId} /> : null;
        }
        return <JobBlock key={g.ms[0]?.id} jobId={g.jobId} ms={g.ms} onRetry={gi === lastJob && !busy && lastUserText ? () => onRetry(lastUserText) : null} {...shared} />;
  }
}

function DaySep({ at }: { at: string }) {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const day = today ? "Heute" : d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" });
  return <div className="day-sep">{`${day}, ${time}`}</div>;
}
