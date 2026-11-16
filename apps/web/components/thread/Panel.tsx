"use client";

import { useEffect, useRef, useState } from "react";
import { get, post, upload } from "@/lib/api";
import { bytes, money, relTime } from "@/lib/format";
import type { CheckpointDTO, FileDTO, JobDTO, WorkspaceEntry } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";
import { SandboxFrame } from "./HtmlCard";
import type { OpenTarget } from "./Messages";

export type TermLine = { toolCallId: string; stream: "stdout" | "stderr" | "cmd"; data: string };
export type BrowserState = { url: string; title: string; screenshotFileId: string | null } | null;

type Tab = { id: string; title: string; icon: IconName; target?: OpenTarget; closable: boolean };

const BASE: Tab[] = [
  { id: "files", title: "Dateien", icon: "folder", closable: false },
  { id: "terminal", title: "Terminal", icon: "terminal", closable: false },
  { id: "browser", title: "Browser", icon: "globe", closable: false },
  { id: "job", title: "Prüfpunkte", icon: "check", closable: false },
];

function previewKind(name: string, mediaType?: string): "image" | "pdf" | "html" | "text" | "none" {
  const mt = mediaType ?? "";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (mt.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "image";
  if (mt === "application/pdf" || ext === "pdf") return "pdf";
  if (mt === "text/html" || ext === "html" || ext === "htm") return "html";
  if (mt.startsWith("text/") || ["json", "md", "txt", "csv", "log", "py", "js", "ts", "sh", "yaml", "yml", "xml", "css", "toml", "ini", "sql", "eml"].includes(ext)) return "text";
  return "none";
}

function Preview({ target, threadId }: { target: OpenTarget; threadId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const name = target.kind === "file" ? target.file.name : target.kind === "path" ? target.path.split("/").pop() ?? target.path : target.title;
  const url = target.kind === "file" ? `/api/files/${target.file.id}` : target.kind === "path" ? `/api/threads/${threadId}/workspace/file?path=${encodeURIComponent(target.path)}` : "";
  const kind = target.kind === "html" ? "html" : previewKind(name, target.kind === "file" ? target.file.mediaType : undefined);
  useEffect(() => {
    setText(null);
    setErr(null);
    if (target.kind === "html") return setText(target.html);
    if (kind !== "text" && kind !== "html") return;
    fetch(url, { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) throw new Error(`Fehler ${r.status}`);
        const t = await r.text();
        setText(t.length > 400_000 ? `${t.slice(0, 400_000)}\n…` : t);
      })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  }, [url, kind, target]);
  return (
    <>
      <div className="view-head">
        <span className="sheet-sub mono">{target.kind === "path" ? target.path : name}</span>
        {url && <span className="view-btns"><a className="btn ghost sm" href={`${url}${url.includes("?") ? "&" : "?"}download=1`}>Herunterladen</a></span>}
      </div>
      {err && <div className="errline">{err}</div>}
      {kind === "image" && <img className="preview-img" src={url} alt={name} />}
      {kind === "pdf" && <iframe className="preview-frame" src={url} title={name} />}
      {kind === "html" && text !== null && <SandboxFrame html={text} className="preview-frame" />}
      {kind === "text" && text !== null && <pre className="preview-text">{text}</pre>}
      {kind === "none" && <div className="idle"><Icon name="file" /><div className="idle-t">Keine Vorschau</div><div className="idle-s">Lade die Datei herunter, um sie zu öffnen.</div></div>}
    </>
  );
}

function FilesView({ threadId, version, onOpen, projectName }: { threadId: string; version: number; onOpen: (t: OpenTarget) => void; projectName: string | null }) {
  const [entries, setEntries] = useState<WorkspaceEntry[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const load = () => get<WorkspaceEntry[]>(`/threads/${threadId}/workspace`).then(setEntries, () => setEntries([]));
  useEffect(() => {
    void load();
  }, [threadId, version]);
  return (
    <>
      <div className="view-head">
        <span className="sheet-sub">{projectName ? `Dateien in „${projectName}“` : "Dateien dieses Threads"}</span>
        <span className="view-btns">
          <button className="btn ghost sm" onClick={() => void load()}>Neu laden</button>
          <button className="btn ghost sm" disabled={busy} onClick={() => input.current?.click()}>Hinzufügen</button>
        </span>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!files.length) return;
          setBusy(true);
          try {
            await upload<FileDTO[]>(`/threads/${threadId}/uploads`, files);
            await load();
          } finally {
            setBusy(false);
          }
        }}
      />
      {entries === null ? (
        <div className="skel"><i style={{ width: "70%" }} /><i style={{ width: "50%" }} /><i style={{ width: "60%" }} /></div>
      ) : entries.length === 0 ? (
        <div className="idle"><Icon name="folder" /><div className="idle-t">Noch keine Dateien</div><div className="idle-s">Dateien, die du hochlädst oder BibuWork erstellt, erscheinen hier.</div></div>
      ) : (
        <div className="filelist">
          {entries.map((e) => {
            const depth = e.path.split("/").length - 1;
            return e.type === "dir" ? (
              <div key={e.path} className="filerow folder" style={{ paddingLeft: 10 + depth * 16 }}><Icon name="folder" />{e.name}</div>
            ) : (
              <button key={e.path} className="filerow" style={{ paddingLeft: 10 + depth * 16 }} onClick={() => onOpen({ kind: "path", path: e.path })}>
                <Icon name="file" />
                <span className="item-text">{e.name}</span>
                <span className="muted" style={{ marginLeft: "auto", fontSize: 11 }}>{bytes(e.size)}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function TerminalView({ lines, threadId, box }: { lines: TermLine[]; threadId: string; box: string }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
  }, [lines]);
  return (
    <>
      <div className="rows">
        <div className="row"><span>Box</span><span className="state"><span className={`dot${box === "running" ? " ok" : ""}`} />{box === "running" ? "Läuft" : box === "starting" ? "Startet" : "Gestoppt"}</span></div>
      </div>
      <pre className="term" ref={ref}>
        {lines.length === 0 ? <span className="muted">Noch keine Ausgabe. Shell Befehle erscheinen hier live.</span> : lines.map((l, i) => <span key={i} className={l.stream === "cmd" ? "cmd" : l.stream === "stderr" ? "err" : ""}>{l.data}</span>)}
      </pre>
      {box === "running" && <button className="btn ghost" style={{ width: "fit-content" }} onClick={() => void post(`/threads/${threadId}/box/stop`)}>Box stoppen</button>}
    </>
  );
}

function BrowserView({ state }: { state: BrowserState }) {
  if (!state) return <div className="idle"><Icon name="globe" /><div className="idle-t">Kein Browser aktiv</div><div className="idle-s">Im Mode Browser oder Voll öffnet BibuWork hier Webseiten in einer eigenen Sitzung.</div></div>;
  return (
    <div className="live-box wide">
      <div className="live-bar">
        <span className="live-dots"><i /><i /><i /></span>
        <span className="live-url">{state.url}</span>
        <span className="live-badge"><i />Live</span>
      </div>
      {state.screenshotFileId ? <img className="shot" src={`/api/files/${state.screenshotFileId}`} alt={state.title} /> : <div className="live-page"><div className="live-title">{state.title}</div></div>}
    </div>
  );
}

function JobView({ job, checkpoints }: { job: JobDTO | null; checkpoints: CheckpointDTO[] }) {
  if (!job) return <div className="idle"><Icon name="check" /><div className="idle-t">Noch kein Job</div><div className="idle-s">Jede Aufgabe läuft als Job in Schritten mit Prüfpunkten.</div></div>;
  return (
    <>
      <div className="rows">
        <div className="row"><span>Status</span><span className="state"><span className={`status-dot ${job.status}`} />{job.status === "running" ? "Läuft" : job.status === "waiting" ? "Wartet auf Freigabe" : job.status === "paused" ? "Pausiert" : job.status === "done" ? "Fertig" : job.status === "failed" ? "Fehler" : job.status === "queued" ? "Wartet" : "Abgebrochen"}</span></div>
        <div className="row"><span>Schritte</span><span>{job.step} von {job.maxSteps}</span></div>
        <div className="row"><span>Kosten</span><span>{money(job.costUsd)}</span></div>
        <div className="row"><span>Tokens</span><span>{(job.inputTokens + job.outputTokens).toLocaleString("de-DE")}</span></div>
        {job.pauseReason && <div className="row"><span>Grund</span><span style={{ textAlign: "right" }}>{job.pauseReason}</span></div>}
        {job.error && <div className="row"><span>Fehler</span><span style={{ textAlign: "right" }}>{job.error}</span></div>}
      </div>
      <div className="pg-list">
        <ul className="cp-list" style={{ paddingTop: 12 }}>
          {checkpoints.length === 0 && <li><span /><span className="muted">Noch keine Prüfpunkte</span></li>}
          {checkpoints.map((c) => (
            <li key={c.id}><span>{c.step}</span><span>{c.summary}</span><em>{money(c.costUsd)} · {relTime(c.createdAt)}</em></li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function ThreadPanel(props: {
  threadId: string;
  projectName: string | null;
  open: OpenTarget | null;
  openSeq: number;
  filesVersion: number;
  terminal: TermLine[];
  box: string;
  browser: BrowserState;
  job: JobDTO | null;
  checkpoints: CheckpointDTO[];
  focus: string | null;
  onClose: () => void;
  onOpen: (t: OpenTarget) => void;
}) {
  const [tabs, setTabs] = useState<Tab[]>(BASE);
  const [active, setActive] = useState("files");

  useEffect(() => {
    if (!props.open) return;
    const t = props.open;
    const id = t.kind === "file" ? `f:${t.file.id}` : t.kind === "path" ? `p:${t.path}` : `h:${t.title}`;
    const title = t.kind === "file" ? t.file.name : t.kind === "path" ? (t.path.split("/").pop() ?? t.path) : t.title;
    setTabs((list) => (list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? { ...x, target: t } : x)) : [...list, { id, title, icon: t.kind === "html" ? "canvas" : "file", target: t, closable: true }]));
    setActive(id);
  }, [props.open, props.openSeq]);

  useEffect(() => {
    if (props.focus) setActive(props.focus.split(":")[0] ?? "files");
  }, [props.focus]);

  const current = tabs.find((t) => t.id === active) ?? tabs[0];

  return (
    <>
      <div className="tabbar">
        <div className="tabs" role="tablist">
          {tabs.map((t) => (
            <div key={t.id} className={`tab${t.id === active ? " active" : ""}`}>
              <button className="tab-main" role="tab" aria-selected={t.id === active} onClick={() => setActive(t.id)}>
                <Icon name={t.icon} />
                <span className={`tab-title${t.closable ? " mono" : ""}`}>{t.title}</span>
              </button>
              {t.closable && (
                <button
                  className="tab-x"
                  aria-label="Tab schließen"
                  onClick={() => {
                    setTabs((list) => list.filter((x) => x.id !== t.id));
                    if (active === t.id) setActive("files");
                  }}
                >
                  <Icon name="x" />
                </button>
              )}
            </div>
          ))}
        </div>
        <span className="spacer" />
        <button className="icon-btn" onClick={props.onClose} aria-label="Seitenleiste ausblenden" title="Seitenleiste ausblenden"><Icon name="panel" /></button>
      </div>
      <div className="panel-view" key={current?.id}>
        {current?.id === "files" && <FilesView threadId={props.threadId} version={props.filesVersion} onOpen={props.onOpen} projectName={props.projectName} />}
        {current?.id === "terminal" && <TerminalView lines={props.terminal} threadId={props.threadId} box={props.box} />}
        {current?.id === "browser" && <BrowserView state={props.browser} />}
        {current?.id === "job" && <JobView job={props.job} checkpoints={props.checkpoints} />}
        {current?.target && <Preview target={current.target} threadId={props.threadId} />}
      </div>
    </>
  );
}
