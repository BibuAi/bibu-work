"use client";

import { useEffect, useRef, useState } from "react";
import { get, post, upload } from "@/lib/api";
import { bytes, money, relTime } from "@/lib/format";
import type { CheckpointDTO, FileDTO, JobDTO, WorkspaceEntry } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";
import { SandboxFrame } from "./HtmlCard";
import { Markdown, type OpenTarget } from "./Messages";
import { useApp } from "../AppContext";
import { middleClick, wheelSideways } from "../Resizer";

export type TermLine = { toolCallId: string; stream: "stdout" | "stderr" | "cmd"; data: string };
export type BrowserState = { url: string; title: string; screenshotFileId: string | null } | null;

type Tab = { id: string; title: string; icon: IconName; target?: OpenTarget; closable: boolean };

const VIEWS: Array<Tab & { sub: string }> = [
  { id: "files", title: "Dateien", icon: "folder", closable: true, sub: "Dateien im Ordner des Bots ansehen und hochladen" },
  { id: "terminal", title: "Konsole", icon: "terminal", closable: true, sub: "Die Shell der VM des Bots: Befehle live mitlesen und selbst ausführen" },
  { id: "screen", title: "Bildschirm", icon: "monitor", closable: true, sub: "Der Desktop der VM, wenn der Bot einen Bildschirm hat" },
  { id: "browser", title: "Browser", icon: "globe", closable: true, sub: "Was der Agent gerade im Browser sieht" },
  { id: "job", title: "Prüfpunkte", icon: "check", closable: true, sub: "Schritte, Kosten und Prüfpunkte des Jobs" },
  { id: "ask", title: "Nebenfrage", icon: "chat", closable: true, sub: "Kurz etwas fragen, ohne dass es im Chat landet" },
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

function ImageView({ url, name }: { url: string; name: string }) {
  const [zoom, setZoom] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setZoom(null), [url]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const img = el.querySelector("img");
      setZoom((z) => {
        const base = z ?? (img ? img.clientWidth / Math.max(1, img.naturalWidth) : 1);
        return Math.min(8, Math.max(0.1, base * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  return (
    <div className={`pv-img${zoom === null ? " fit" : ""}`} ref={box}>
      <img
        src={url}
        alt={name}
        style={zoom === null ? undefined : { width: `calc(var(--nw) * ${zoom})` }}
        onLoad={(e) => e.currentTarget.style.setProperty("--nw", `${e.currentTarget.naturalWidth}px`)}
        onClick={() => setZoom((z) => (z === null ? 1 : null))}
        title={zoom === null ? "Klicken für Originalgröße, Strg und Mausrad zum Zoomen" : "Klicken zum Einpassen"}
      />
      {zoom !== null && <span className="pv-zoom">{Math.round(zoom * 100)} %</span>}
    </div>
  );
}

function Preview({ target, threadId }: { target: OpenTarget; threadId: string }) {
  const { panelMax, setPanelMax } = useApp();
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [wrap, setWrap] = useState(true);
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
    <div className={`pv pv-${kind}`}>
      <div className="pv-bar">
        <span className="pv-path mono" title={target.kind === "path" ? target.path : name}>{target.kind === "path" ? target.path : name}</span>
        <span className="pv-btns">
          {kind === "text" && (
            <button className={`icon-btn sm${wrap ? " on" : ""}`} onClick={() => setWrap(!wrap)} aria-pressed={wrap} title="Zeilen umbrechen" aria-label="Zeilen umbrechen"><Icon name="wrap" /></button>
          )}
          {url && <a className="icon-btn sm" href={url} target="_blank" rel="noopener noreferrer" title="In neuem Browser Tab öffnen" aria-label="In neuem Browser Tab öffnen"><Icon name="external" /></a>}
          {url && <a className="icon-btn sm" href={`${url}${url.includes("?") ? "&" : "?"}download=1`} title="Herunterladen" aria-label="Herunterladen"><Icon name="download" /></a>}
          <button className="icon-btn sm" onClick={() => setPanelMax(!panelMax)} title={panelMax ? "Verkleinern (Esc)" : "Groß anzeigen (Strg Umschalt .)"} aria-label={panelMax ? "Verkleinern" : "Groß anzeigen"}>
            <Icon name={panelMax ? "minimize" : "maximize"} />
          </button>
        </span>
      </div>
      {err && <div className="errline">{err}</div>}
      {kind === "image" && <ImageView url={url} name={name} />}
      {kind === "pdf" && <iframe className="preview-frame" src={url} title={name} />}
      {kind === "html" && text !== null && <SandboxFrame html={text} className="preview-frame" kit={target.kind === "html"} />}
      {kind === "text" && text !== null && <pre className={`preview-text pv-text${wrap ? "" : " nowrap"}`}>{text}</pre>}
      {(kind === "text" || kind === "html") && text === null && !err && <div className="skel"><i style={{ width: "70%" }} /><i style={{ width: "50%" }} /><i style={{ width: "60%" }} /></div>}
      {kind === "none" && <div className="idle"><Icon name="file" /><div className="idle-t">Keine Vorschau</div><div className="idle-s">Lade die Datei herunter, um sie zu öffnen.</div></div>}
    </div>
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

function TerminalView({ lines, threadId, box, botName }: { lines: TermLine[]; threadId: string; box: string; botName: string | null }) {
  const ref = useRef<HTMLPreElement>(null);
  const [cmd, setCmd] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [hi, setHi] = useState(-1);
  useEffect(() => {
    const el = ref.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
  }, [lines]);
  const run = async () => {
    const c = cmd.trim();
    if (!c || busy) return;
    setBusy(true);
    setHistory((h) => [...h.filter((x) => x !== c), c].slice(-50));
    setHi(-1);
    setCmd("");
    try {
      await post(`/threads/${threadId}/console`, { command: c });
    } catch {
      return;
    } finally {
      setBusy(false);
      const el = ref.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  };
  return (
    <div className="console">
      <div className="rows">
        <div className="row"><span>VM{botName ? ` von ${botName}` : ""}</span><span className="state"><span className={`dot${box === "running" ? " ok" : ""}`} />{box === "running" ? "Läuft" : box === "starting" ? "Startet" : "Pausiert"}</span></div>
      </div>
      <pre className="term" ref={ref}>
        {lines.length === 0 ? <span className="muted">Noch keine Ausgabe. Befehle des Bots und deine eigenen erscheinen hier live.</span> : lines.map((l, i) => <span key={i} className={l.stream === "cmd" ? "cmd" : l.stream === "stderr" ? "err" : ""}>{l.data}</span>)}
      </pre>
      <form
        className="console-in"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}>
        <span className="console-prompt">$</span>
        <input
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && history.length) {
              e.preventDefault();
              const i = hi < 0 ? history.length - 1 : Math.max(0, hi - 1);
              setHi(i);
              setCmd(history[i] ?? "");
            } else if (e.key === "ArrowDown" && hi >= 0) {
              e.preventDefault();
              const i = hi + 1;
              setHi(i >= history.length ? -1 : i);
              setCmd(i >= history.length ? "" : (history[i] ?? ""));
            }
          }}
          placeholder={busy ? "läuft …" : "Befehl in der VM ausführen, zum Beispiel ls -la"}
          spellCheck={false}
          autoComplete="off"
          aria-label="Befehl"
        />
        {busy ? <span className="spin" /> : <button className="icon-btn sm" type="submit" aria-label="Ausführen" disabled={!cmd.trim()}><Icon name="send" /></button>}
      </form>
    </div>
  );
}

function ScreenPanel({ threadId, screen, botScreen }: { threadId: string; screen: { active: boolean; frame: string | null }; botScreen: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  if (!botScreen)
    return (
      <div className="idle">
        <Icon name="monitor" />
        <div className="idle-t">Kein Bildschirm</div>
        <div className="idle-s">Dieser Bot hat keinen Desktop in seiner VM. Du kannst ihn in den Einstellungen des Bots einschalten.</div>
      </div>
    );
  return (
    <div className="screen-panel">
      {screen.frame ? <img className="screen-img" src={`data:image/jpeg;base64,${screen.frame}`} alt="Bildschirm der VM" /> : <div className="idle"><Icon name="monitor" /><div className="idle-s">{screen.active ? "Bild kommt gleich …" : "Der Bildschirm wird nicht übertragen."}</div></div>}
      <div className="screen-actions">
        {screen.active ? (
          <button className="btn ghost" onClick={() => void post(`/threads/${threadId}/screen/stop`)}>Übertragung beenden</button>
        ) : (
          <button className="btn solid" onClick={() => void post(`/threads/${threadId}/screen/start`).then(() => setErr(null), (e: unknown) => setErr(e instanceof Error ? e.message : String(e)))}>Bildschirm ansehen</button>
        )}
        {err && <span className="errline">{err}</span>}
      </div>
    </div>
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
  /** The desktop of the Bot's VM, if it has one. */
  screen: { active: boolean; frame: string | null };
  botScreen: boolean;
  browser: BrowserState;
  job: JobDTO | null;
  checkpoints: CheckpointDTO[];
  focus: string | null;
  onClose: () => void;
  onOpen: (t: OpenTarget) => void;
}) {
  const { panelMax, setPanelMax } = useApp();
  // Nothing is open at first: the panel shows its overview, views open as tabs from there.
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const history = useRef<string[]>([]);
  const tabsRef = useRef<HTMLDivElement>(null);

  const activate = (id: string | null) => {
    setActive((prev) => {
      if (prev && prev !== id) history.current = [...history.current.filter((x) => x !== prev && x !== id), prev].slice(-20);
      return id;
    });
  };

  const openView = (id: string) => {
    const v = VIEWS.find((x) => x.id === id);
    if (!v) return;
    setTabs((list) => (list.some((x) => x.id === id) ? list : [...list, { id: v.id, title: v.title, icon: v.icon, closable: true }]));
    activate(id);
  };

  useEffect(() => {
    if (!props.open) return;
    const t = props.open;
    const id = t.kind === "file" ? `f:${t.file.id}` : t.kind === "path" ? `p:${t.path}` : `h:${t.title}`;
    const title = t.kind === "file" ? t.file.name : t.kind === "path" ? (t.path.split("/").pop() ?? t.path) : t.title;
    const icon: IconName = t.kind === "html" ? "canvas" : previewKind(title, t.kind === "file" ? t.file.mediaType : undefined) === "image" ? "image" : "file";
    setTabs((list) => (list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? { ...x, target: t } : x)) : [...list, { id, title, icon, target: t, closable: true }]));
    activate(id);
  }, [props.open, props.openSeq]);

  useEffect(() => {
    if (props.focus) openView(props.focus.split(":")[0] ?? "files");
  }, [props.focus]);

  useEffect(() => {
    tabsRef.current?.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length]);

  const close = (ids: string[]) => {
    const gone = new Set(ids);
    const left = tabs.filter((x) => !gone.has(x.id));
    setTabs(left);
    history.current = history.current.filter((x) => !gone.has(x));
    if (active && gone.has(active)) setActive([...history.current].reverse().find((h) => left.some((x) => x.id === h)) ?? left[left.length - 1]?.id ?? null);
    if (!left.some((x) => x.target) && panelMax) setPanelMax(false);
  };

  const current = tabs.find((t) => t.id === active) ?? null;
  const live = (id: string) => (id === "terminal" ? props.box === "running" : id === "screen" ? props.screen.active : id === "browser" ? Boolean(props.browser) : id === "job" ? props.job?.status === "running" : false);
  const status = (id: string) =>
    id === "terminal" ? (props.box === "running" ? "VM läuft" : props.box === "starting" ? "VM startet" : "VM pausiert")
    : id === "screen" ? (!props.botScreen ? "Kein Bildschirm" : props.screen.active ? "Wird übertragen" : "Bereit")
    : id === "browser" ? (props.browser ? props.browser.title || props.browser.url : "Kein Browser aktiv")
    : id === "job" ? (props.job ? `Schritt ${props.job.step} von ${props.job.maxSteps}` : "Noch kein Job")
    : props.projectName ? `Ordner von ${props.projectName}` : "Dieser Chat";

  return (
    <>
      <div className="tabbar">
        <div className="tabs" role="tablist" ref={tabsRef} onWheel={wheelSideways}>
          {tabs.map((t) => (
            <div
              key={t.id}
              className={`tab${t.id === active ? " active" : ""}${t.target ? " doc" : ""}`}
              title={`${t.title}
Mittelklick schließt${t.target ? ", Doppelklick zeigt groß an" : ""}`}
              {...middleClick(() => close([t.id]))}
              onDoubleClick={() => t.target && setPanelMax(!panelMax)}
            >
              <button className="tab-main" role="tab" aria-selected={t.id === active} onClick={() => activate(t.id)}>
                <Icon name={t.icon} />
                <span className={`tab-title${t.target ? " mono" : ""}`}>{t.title}</span>
                {live(t.id) && <i className="tab-live" aria-label="aktiv" />}
              </button>
              <button className="tab-x" aria-label={`${t.title} schließen`} onClick={() => close([t.id])}>
                <Icon name="x" />
              </button>
            </div>
          ))}
          <button className={`tab-add${active === null ? " on" : ""}`} onClick={() => activate(null)} aria-label="Übersicht" title="Übersicht"><Icon name="plus" /></button>
        </div>
        <span className="spacer" />
        {current?.target && (
          <button className="icon-btn sm" onClick={() => setPanelMax(!panelMax)} aria-label={panelMax ? "Verkleinern" : "Groß anzeigen"} title={panelMax ? "Verkleinern (Esc)" : "Groß anzeigen (Strg Umschalt .)"}><Icon name={panelMax ? "minimize" : "maximize"} /></button>
        )}
        <button className="icon-btn sm" onClick={props.onClose} aria-label="Seitenleiste ausblenden" title="Seitenleiste ausblenden (Strg .)"><Icon name="x" /></button>
      </div>
      <div className={`panel-view${current?.target ? " has-preview" : ""}`} key={current?.id ?? "home"}>
        {current === null && (
          <div className="pl-home">
            <div className="pl-head">Öffnen</div>
            <div className="pl-grid">
              {VIEWS.map((v) => (
                <button key={v.id} className={`pl-tile${tabs.some((t) => t.id === v.id) ? " open" : ""}`} onClick={() => openView(v.id)}>
                  <span className="pl-ic"><Icon name={v.icon} /></span>
                  <span className="pl-t">{v.title}{live(v.id) && <i className="tab-live" />}</span>
                  <span className="pl-s">{v.sub}</span>
                  <span className="pl-st">{status(v.id)}</span>
                </button>
              ))}
            </div>
            {tabs.some((t) => t.target) && (
              <>
                <div className="pl-head">Offene Vorschauen</div>
                <div className="filelist">
                  {tabs.filter((t) => t.target).map((t) => (
                    <button key={t.id} className="filerow" onClick={() => activate(t.id)}><Icon name={t.icon} /><span className="item-text">{t.title}</span></button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {current?.id === "files" && <FilesView threadId={props.threadId} version={props.filesVersion} onOpen={props.onOpen} projectName={props.projectName} />}
        {current?.id === "terminal" && <TerminalView lines={props.terminal} threadId={props.threadId} box={props.box} botName={props.projectName} />}
        {current?.id === "screen" && <ScreenPanel threadId={props.threadId} screen={props.screen} botScreen={props.botScreen} />}
        {current?.id === "browser" && <BrowserView state={props.browser} />}
        {current?.id === "job" && <JobView job={props.job} checkpoints={props.checkpoints} />}
        {current?.id === "ask" && <AskView threadId={props.threadId} botName={props.projectName} />}
        {current?.target && <Preview target={current.target} threadId={props.threadId} />}
      </div>
    </>
  );
}

/** A side question: the Bot answers from the chat and its knowledge, without tools, and nothing
 *  of it goes into the chat. The questions stay here until the panel closes. */
function AskView({ threadId, botName }: { threadId: string; botName: string | null }) {
  const [items, setItems] = useState<Array<{ q: string; a: string | null; err?: string }>>([]);
  const [q, setQ] = useState("");
  const busy = items.some((i) => i.a === null && !i.err);
  const ask = async () => {
    const question = q.trim();
    if (!question || busy) return;
    setQ("");
    setItems((l) => [...l, { q: question, a: null }]);
    try {
      const r = await post<{ answer: string }>(`/threads/${threadId}/ask`, { question });
      setItems((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, a: r.answer || "(keine Antwort)" } : x)));
    } catch (err) {
      setItems((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, err: err instanceof Error ? err.message : String(err) } : x)));
    }
  };
  return (
    <div className="panel-view ask-view">
      {items.length === 0 && (
        <div className="idle">
          <Icon name="chat" />
          <div className="idle-t">Nebenfrage an {botName ?? "den Bot"}</div>
          <div className="idle-s">Zum Beispiel: Was war nochmal das Ergebnis von vorhin? Die Frage stört die laufende Arbeit nicht und landet nicht im Chat.</div>
        </div>
      )}
      {items.map((it, i) => (
        <div className="ask-item" key={i}>
          <div className="ask-q">{it.q}</div>
          {it.err ? <div className="errline">{it.err}</div> : it.a === null ? <div className="ask-a muted"><span className="spin" /> denkt nach …</div> : <div className="ask-a md"><Markdown text={it.a} className="md" /></div>}
        </div>
      ))}
      <form
        className="ask-in"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Frag ${botName ?? "den Bot"} kurz etwas`} />
        <button className="send" disabled={!q.trim() || busy} aria-label="Fragen"><Icon name="up" /></button>
      </form>
    </div>
  );
}
