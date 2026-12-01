"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, del, get, patch, post, subscribe, upload } from "@/lib/api";
import type { ApprovalDTO, CheckpointDTO, FileDTO, JobDTO, MessageDTO, PermissionMode, ProviderId, ThreadDTO, ThreadEvent } from "@/lib/types";
import type { MenuItem } from "../ui";
import { PermissionPicker } from "./PermissionPicker";
import { ApprovalCard } from "./ApprovalCard";
import { ScreenView, type ScreenState } from "./ScreenView";
import { useApp } from "../AppContext";
import { Icon } from "../Icon";
import { MainHead } from "../Shell";
import { Menu } from "../ui";
import { useThreadMenu } from "../useThreadMenu";
import { Composer, type PendingAttachment } from "./Composer";
import { botMood, MessageList, workStatus, type OpenTarget } from "./Messages";
import { Bot } from "../auth/Bot";
import { botVars } from "@/lib/bibu";
import { EmptyHero } from "./EmptyHero";
import { Glyph } from "./ToolGlyph";
import { ThreadPanel, type BrowserState, type TermLine } from "./Panel";
import { BotAvatar, BotStack } from "../BotAvatar";
import { BotDialog } from "../bots/BotDialog";
import { ChatBotsDialog } from "../bots/ChatDialogs";
import type { BotDTO } from "@/lib/types";

type ModelOptions = { defaultProvider: ProviderId | null; providers: Array<{ id: ProviderId; label: string; defaultModel: string | null; models: Array<{ id: string; name: string }> }> };

type ThreadData = { thread: ThreadDTO; messages: MessageDTO[]; job: JobDTO | null; jobs?: JobDTO[]; checkpoints: CheckpointDTO[]; files: FileDTO[]; approvals: ApprovalDTO[] };

const ACTIVE = ["queued", "running", "paused", "waiting"];

function mergeApproval(list: ApprovalDTO[], a: ApprovalDTO): ApprovalDTO[] {
  const rest = list.filter((x) => x.id !== a.id);
  return a.status === "pending" ? [...rest, a] : rest;
}


function applyDelta(list: MessageDTO[], id: string, delta: string, kind: "text" | "reasoning"): MessageDTO[] {
  return list.map((m) => {
    if (m.id !== id) return m;
    const parts = [...m.parts];
    const last = parts[parts.length - 1];
    if (last && last.type === kind) parts[parts.length - 1] = { ...last, text: last.text + delta };
    else parts.push(kind === "text" ? { type: "text", text: delta } : { type: "reasoning", text: delta });
    return { ...m, parts };
  });
}

export function ThreadView({ threadId, projectId: initialProject, kind: newKind = "chat" }: { threadId?: string; projectId?: string; kind?: "chat" }) {
  const router = useRouter();
  const { me, bots, threads: allThreads, setPanel, panelOpen, setPanelOpen, toast, reloadMe, openSettings, prefs, markSeen, wakeups, reloadWakeups } = useApp();
  const [editBot, setEditBot] = useState<BotDTO | null>(null);
  const [botsFor, setBotsFor] = useState<ThreadDTO | null>(null);
  const threadMenu = useThreadMenu({ onBots: setBotsFor, onEditBot: (id) => setEditBot(bots.find((b) => b.id === id) ?? null) });
  const [data, setData] = useState<ThreadData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [files, setFiles] = useState<Map<string, FileDTO>>(new Map());
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [terminal, setTerminal] = useState<TermLine[]>([]);
  const [browser, setBrowser] = useState<BrowserState>(null);
  const [box, setBox] = useState("stopped");
  const [screen, setScreen] = useState<ScreenState>({ active: false, expiresAt: null, frame: null, at: null });
  const [filesVersion, setFilesVersion] = useState(0);
  const [open, setOpen] = useState<OpenTarget | null>(null);
  const [openSeq, setOpenSeq] = useState(0);
  const [focus, setFocus] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [newMode, setNewMode] = useState<PermissionMode | null>(null);
  const [newModel, setNewModel] = useState<{ provider: ProviderId; model: string } | null>(null);
  const [modelOptions, setModelOptions] = useState<ModelOptions | null>(null);
  const [newProject, setNewProject] = useState<string | null>(initialProject ?? null);
  const [dragging, setDragging] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const attSeq = useRef(0);

  useEffect(() => {
    setRoot(document.getElementById("panel-root"));
    setPanel(true);
    return () => setPanel(null);
  }, [setPanel]);

  useEffect(() => setNewProject(initialProject ?? null), [initialProject]);

  const [wsFiles, setWsFiles] = useState<Array<{ path: string; name: string; size: number }>>([]);
  useEffect(() => {
    const url = threadId ? `/threads/${threadId}/workspace` : newProject ? `/projects/${newProject}/files` : null;
    if (!url) return setWsFiles([]);
    let alive = true;
    get<Array<{ path: string; name: string; type: string; size: number }>>(url).then(
      (list) => alive && setWsFiles(list.filter((e) => e.type === "file").map((e) => ({ path: e.path, name: e.name, size: e.size }))),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [threadId, newProject, filesVersion]);

  const sleepingWake = threadId ? wakeups.find((w) => w.threadId === threadId) : undefined;

  useEffect(() => {
    let alive = true;
    get<ModelOptions>("/model-options").then((o) => alive && setModelOptions(o), () => undefined);
    return () => {
      alive = false;
    };
  }, [me?.provider, me?.chatgpt.connected, me?.instance.hasAnthropic, me?.instance.hasOpenai]);

  const load = useCallback(async () => {
    if (!threadId) return;
    try {
      const d = await get<ThreadData>(`/threads/${threadId}`);
      setData(d);
      setFiles(new Map(d.files.map((f) => [f.id, f])));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, [threadId]);

  useEffect(() => {
    setData(null);
    setTerminal([]);
    setBrowser(null);
    setAttachments([]);
    setStreamingId(null);
    setScreen({ active: false, expiresAt: null, frame: null, at: null });
    if (!threadId) return;
    void load();
    void get<{ active: boolean; expiresAt: string | null }>(`/threads/${threadId}/screen`).then((s) => setScreen((cur) => ({ ...cur, ...s })), () => undefined);
    void get<Array<{ toolCallId: string; stream: TermLine["stream"]; data: string }>>(`/threads/${threadId}/terminal`).then(setTerminal, () => undefined);
    void get<{ running: boolean }>(`/threads/${threadId}/box`).then((b) => setBox(b.running ? "running" : "stopped"), () => undefined);
  }, [threadId, load]);

  const fetchFile = useCallback(async (id: string) => {
    try {
      const f = await get<FileDTO>(`/files/${id}/meta`);
      setFiles((m) => new Map(m).set(f.id, f));
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    if (!threadId) return;
    return subscribe<ThreadEvent>(
      `/threads/${threadId}/events`,
      (e) => {
        switch (e.type) {
          case "message.created":
            setData((d) => (d && !d.messages.some((m) => m.id === e.message.id) ? { ...d, messages: [...d.messages, e.message] } : d));
            if (e.message.role === "assistant" && e.message.kind !== "notice") setStreamingId(e.message.id);
            break;
          case "message.deleted":
            setData((d) => (d ? { ...d, messages: d.messages.filter((m) => m.id !== e.messageId) } : d));
            break;
          case "message.updated":
            setData((d) => (d ? { ...d, messages: d.messages.map((m) => (m.id === e.message.id ? e.message : m)) } : d));
            for (const p of e.message.parts) if (p.type === "tool-call") for (const id of p.fileIds ?? []) void fetchFile(id);
            break;
          case "message.delta":
            setData((d) => (d ? { ...d, messages: applyDelta(d.messages, e.messageId, e.delta, "text") } : d));
            break;
          case "message.reasoning":
            setData((d) => (d ? { ...d, messages: applyDelta(d.messages, e.messageId, e.delta, "reasoning") } : d));
            break;
          case "job.updated":
            // Several Bots can work at once: keep every unfinished job of the chat.
            setData((d) => {
              if (!d) return d;
              const others = (d.jobs ?? []).filter((j) => j.id !== e.job.id);
              const jobs = ACTIVE.includes(e.job.status) ? [e.job, ...others] : others;
              return { ...d, job: e.job, jobs, checkpoints: d.job?.id === e.job.id ? d.checkpoints : [] };
            });
            if (e.job.status !== "running") setStreamingId(null);
            break;
          case "checkpoint":
            setData((d) => (d ? { ...d, checkpoints: [...d.checkpoints.filter((c) => c.id !== e.checkpoint.id), e.checkpoint] } : d));
            break;
          case "thread.updated":
            setData((d) => (d ? { ...d, thread: e.thread } : d));
            break;
          case "terminal":
            setTerminal((t) => [...t.slice(-3000), { toolCallId: e.toolCallId, stream: e.stream, data: e.data }]);
            break;
          case "box.status":
            setBox(e.status);
            break;
          case "browser":
            setBrowser({ url: e.url, title: e.title, screenshotFileId: e.screenshotFileId });
            break;
          case "files.changed":
            setFilesVersion((v) => v + 1);
            break;
          case "screen.frame":
            setScreen((s) => ({ ...s, frame: e.data, at: e.at }));
            break;
          case "screen.state":
            setScreen((s) => ({ ...s, active: e.active, expiresAt: e.expiresAt }));
            break;
          case "approval":
            setData((d) => (d ? { ...d, approvals: mergeApproval(d.approvals, e.approval) } : d));
            break;
        }
      },
      () => void load(),
    );
  }, [threadId, load, fetchFile]);

  useEffect(() => {
    const el = scroller.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [data?.messages, atBottom]);

  const thread = data?.thread ?? null;

  useEffect(() => {
    if (threadId && thread) markSeen(threadId);
  }, [threadId, thread?.lastActivityAt, thread?.status, data?.messages.length, markSeen]);
  const mainBot = bots[0] ?? null;
  const project = useMemo(() => bots.find((p) => p.id === (thread ? thread.projectId : (newProject ?? mainBot?.id))) ?? null, [bots, thread, newProject, mainBot]);
  const members = useMemo(() => (thread ? thread.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is BotDTO => Boolean(b)) : project ? [project] : []), [thread, bots, project]);
  const group = members.length > 1;
  const mode: PermissionMode = thread?.permissionMode ?? newMode ?? me?.settings.defaultPermissionMode ?? "text";
  const selProvider: ProviderId | null = (thread ? thread.provider : newModel?.provider) ?? modelOptions?.defaultProvider ?? null;
  const selProviderInfo = modelOptions?.providers.find((p) => p.id === selProvider) ?? null;
  const selModel = (thread ? (thread.provider === selProvider ? thread.model : null) : newModel?.provider === selProvider ? newModel.model : null) ?? selProviderInfo?.defaultModel ?? null;
  const modelLabel = selModel ?? (modelOptions && !modelOptions.providers.length ? "Kein Modell" : "Modell");
  const modelItems: MenuItem[] = !modelOptions
    ? [{ heading: "Lädt…" }]
    : modelOptions.providers.length === 0
      ? [{ heading: "Kein Anbieter eingerichtet" }, { label: "Einstellungen öffnen", icon: "gear", onClick: () => openSettings("model") }]
      : [
          ...modelOptions.providers.flatMap<MenuItem>((p, i) => [
            ...(i > 0 ? [{ sep: true as const }] : []),
            { heading: p.label },
            ...(p.models.length ? p.models : p.defaultModel ? [{ id: p.defaultModel, name: p.defaultModel }] : []).map<MenuItem>((m) => ({
              label: m.name,
              sub: m.id === p.defaultModel ? "Standard" : undefined,
              checked: p.id === selProvider && m.id === selModel,
              onClick: () => void changeModel(p.id, m.id),
            })),
          ]),
          { sep: true },
          { label: "Anbieter verwalten", icon: "gear", onClick: () => openSettings("model") },
        ];
  const job = data?.job ?? null;
  const activeJobs = useMemo(() => (data?.jobs ?? []).filter((j) => ACTIVE.includes(j.status)), [data?.jobs]);
  const working = activeJobs.length > 0 || (job !== null && ACTIVE.includes(job.status));
  const isSub = thread?.kind === "sub";
  // Subagents started from this chat during the running turn.
  const subs = useMemo(
    () => (threadId && working && job?.startedAt ? allThreads.filter((t) => t.kind === "sub" && t.parentThreadId === threadId && t.createdAt >= job.startedAt!) : []),
    [allThreads, threadId, working, job?.startedAt],
  );
  // Every Bot that works right now, with what it does.
  const workers = useMemo(() => {
    if (!data) return [];
    const list = activeJobs.length ? activeJobs : job && ACTIVE.includes(job.status) ? [job] : [];
    return list
      .map((j) => {
        const b = bots.find((x) => x.id === (j.botId ?? thread?.projectId)) ?? project;
        const ms = data.messages.filter((m) => m.jobId === j.id);
        return b ? { job: j, bot: b, ms, text: workStatus(ms, j).text } : null;
      })
      .filter((w): w is NonNullable<typeof w> => w !== null);
  }, [activeJobs, job, data, bots, thread?.projectId, project]);

  const openTarget = useCallback(
    (t: OpenTarget) => {
      setOpen(t);
      setOpenSeq((s) => s + 1);
      setPanelOpen(true);
    },
    [setPanelOpen],
  );

  async function addFiles(list: File[]) {
    const items = list.map((f) => ({ key: `a${++attSeq.current}`, name: f.name, file: f, uploading: Boolean(threadId) }));
    setAttachments((a) => [...a, ...items]);
    if (!threadId) return;
    for (const it of items) {
      try {
        const [dto] = await upload<FileDTO[]>(`/threads/${threadId}/uploads`, [it.file]);
        if (dto) {
          setFiles((m) => new Map(m).set(dto.id, dto));
          setAttachments((a) => a.map((x) => (x.key === it.key ? { key: x.key, name: dto.name, fileId: dto.id } : x)));
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : "Upload fehlgeschlagen");
        setAttachments((a) => a.filter((x) => x.key !== it.key));
      }
    }
  }

  async function addPath(path: string) {
    const name = path.split("/").pop() ?? path;
    if (attachments.some((a) => a.path === path)) return;
    if (!threadId) return setAttachments((a) => [...a, { key: `a${++attSeq.current}`, name, path }]);
    try {
      const f = await post<FileDTO>(`/threads/${threadId}/attach`, { path });
      setFiles((m) => new Map(m).set(f.id, f));
      setAttachments((a) => [...a, { key: `a${++attSeq.current}`, name: f.name, fileId: f.id, path }]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Anhängen fehlgeschlagen");
    }
  }

  async function send(text: string): Promise<boolean> {
    try {
      let id = threadId;
      let fileIds = attachments.filter((a) => a.fileId).map((a) => a.fileId as string);
      if (sleepingWake) {
        await Promise.all(wakeups.filter((w) => w.threadId === threadId).map((w) => del(`/automations/${w.id}`)));
        void reloadWakeups();
      }
      if (!id) {
        const t = await post<ThreadDTO>("/threads", { projectId: project?.id ?? null, kind: newKind, permissionMode: newMode ?? undefined, provider: newModel?.provider ?? null, model: newModel?.model ?? null });
        id = t.id;
        const pending = attachments.filter((a) => a.file).map((a) => a.file as File);
        if (pending.length) fileIds = (await upload<FileDTO[]>(`/threads/${id}/uploads`, pending)).map((f) => f.id);
        for (const a of attachments.filter((x) => x.path && !x.fileId)) {
          const f = await post<FileDTO>(`/threads/${id}/attach`, { path: a.path });
          fileIds.push(f.id);
        }
      }
      await post(`/threads/${id}/messages`, { text, fileIds });
      setAttachments([]);
      setAtBottom(true);
      if (!threadId) router.push(`/t/${id}`);
      return true;
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Senden fehlgeschlagen");
      if (err instanceof ApiError && (err.status === 402 || err.status === 423)) void reloadMe();
      return false;
    }
  }

  async function control(action: "pause" | "resume" | "cancel") {
    if (!threadId) return;
    try {
      await post(`/threads/${threadId}/job`, { action });
      toast(action === "pause" ? "Pausiert am nächsten Prüfpunkt" : action === "resume" ? "Wird fortgesetzt" : "Abgebrochen");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Fehlgeschlagen");
    }
  }

  async function changeModel(provider: ProviderId, model: string) {
    if (!threadId) return setNewModel({ provider, model });
    const t = await patch<ThreadDTO>(`/threads/${threadId}`, { provider, model });
    setData((d) => (d ? { ...d, thread: t } : d));
  }

  async function changeMode(m: PermissionMode) {
    if (!threadId) return setNewMode(m);
    try {
      const t = await patch<ThreadDTO>(`/threads/${threadId}`, { permissionMode: m });
      setData((d) => (d ? { ...d, thread: t } : d));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Ändern fehlgeschlagen");
    }
  }

  const killReason = me?.killSwitch.active ? `Kill Switch aktiv${me.killSwitch.scope === "global" ? " für alle" : ""}${me.killSwitch.reason ? `: ${me.killSwitch.reason}` : ""}. Neue Werkzeugaufrufe sind gesperrt.` : null;
  const blockReason = killReason ?? (me?.budget.exceeded ? me.budget.reason : null);
  const approvals = data?.approvals ?? [];
  const providerProblem = me && !me.provider ? me.providerProblem : null;
  const empty = !threadId || (data !== null && data.messages.length === 0);

  return (
    <main
      className="main"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const list = Array.from(e.dataTransfer.files);
        if (list.length) void addFiles(list);
      }}
    >
      <MainHead
        right={
          <>
            {!isSub && (
              <Menu
                align="right"
                items={modelItems}
                trigger={({ onClick, open }) => (
                  <button className={`head-model${open ? " on" : ""}`} onClick={onClick} aria-haspopup="menu" aria-expanded={open} title="Modell wählen">
                    <Icon name="sparkles" />
                    <span>{modelLabel}</span>
                    <Icon name="chev" className="head-chev" />
                  </button>
                )}
              />
            )}
            <button className={`icon-btn${panelOpen ? " on" : ""}`} onClick={() => setPanelOpen(!panelOpen)} aria-label="Seitenleiste ein- oder ausblenden" title="Konsole, Dateien und Bildschirm (Strg .)">
              <Icon name="panel" />
            </button>
          </>
        }
      >
        {thread && isSub ? (
          <span className="title-btn with-av static">
            {thread.parentThreadId && (
              <button className="icon-btn" onClick={() => router.push(`/t/${thread.parentThreadId}`)} aria-label="Zurück zum Chat" title="Zurück zum Chat">
                <Icon name="chev" className="back-chev" />
              </button>
            )}
            <BotAvatar bot={project} size={24} />
            <span className="title-col">
              <span className="title">{thread.title}</span>
              <span className="title-sub">Subagent von {project?.name ?? "Bibu"}</span>
            </span>
          </span>
        ) : thread ? (
          <Menu
            items={threadMenu.itemsFor(thread)}
            trigger={({ onClick, open }) => (
              <button
                className={`title-btn with-av${open ? " on" : ""}`}
                onClick={onClick}
                onDoubleClick={() => (thread.kind === "dm" ? project && setEditBot(project) : threadMenu.rename(thread))}
                title={thread.kind === "dm" ? "Aktionen, Doppelklick zum Bearbeiten des Bots" : "Aktionen, Doppelklick zum Umbenennen"}
                aria-haspopup="menu"
                aria-expanded={open}>
                {group ? <BotStack bots={members} size={22} /> : <BotAvatar bot={project} size={24} />}
                <span className="title-col">
                  <span className="title">{thread.kind === "dm" ? (project?.name ?? thread.title) : thread.title}</span>
                  <span className="title-sub">
                    {thread.kind === "dm"
                      ? project?.label || "Privater Chat"
                      : thread.kind === "chat" && thread.topic.trim()
                        ? thread.topic
                        : group
                        ? members.map((m) => m.name).join(", ")
                        : (project?.name ?? "")}
                  </span>
                </span>
                <Icon name="chev" />
              </button>
            )}
          />
        ) : (
          !threadId && (
            <span className="title-btn with-av static">
              <BotAvatar bot={project} size={24} />
              <span className="title-col">
                <span className="title">Neuer Chat</span>
                <span className="title-sub">mit {project?.name ?? "Bibu"}</span>
              </span>
            </span>
          )
        )}
      </MainHead>
      <div
        className="thread"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
        }}
      >
        <div className={`col${empty ? " empty" : ""}`}>
          {loadError && <div className="banner err"><Icon name="alert" />{loadError}</div>}
          {empty ? (
            <EmptyHero
              bot={project}
              title={
                thread?.kind === "dm"
                  ? `Hallo ${me?.user.name.split(" ")[0] ?? ""}, hier ist ${project?.name ?? "Bibu"}`
                  : thread?.kind === "chat"
                      ? thread.title
                      : `Neuer Chat mit ${project?.name ?? "Bibu"}`
              }
              sub={
                thread?.kind === "dm"
                  ? `${project?.label ? `${project.label}. ` : ""}Das ist euer privater Chat, er läuft einfach weiter. ${project?.name ?? "Bibu"} merkt sich, was wichtig ist.`
                  : thread?.kind === "chat"
                      ? `${thread.topic.trim() ? `${thread.topic.trim()}. ` : ""}${group ? `Mit ${members.map((m) => m.name).join(", ")}. Sprich einzelne Bots mit @Name an.` : `Mit ${project?.name ?? "Bibu"}.`}`
                      : "Ein Chat zu einem Thema. Schreib, worum es gehen soll."
              }
            />
          ) : (
            data && threadId && (
              <MessageList
                typing={workers.map((w) => w.bot)}
                bots={bots}
                group={group}
                allText={isSub}
                messages={data.messages}
                job={job}
                files={files}
                onOpen={openTarget}
                streamingId={job?.status === "running" ? streamingId : null}
                autoOpen={prefs.autoOpen}
                threadId={threadId}
                onRetry={(t) => void send(t)}
                onShowBrowser={() => {
                  setFocus(`browser:${Date.now()}`);
                  setPanelOpen(true);
                }}
              />
            )
          )}
        </div>
      </div>
      <div className="dock">
        <div className="dock-in">
          <button className={`jump${atBottom ? "" : " show"}`} onClick={() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; setAtBottom(true); }} aria-label="Nach unten"><Icon name="up" className="flip" /></button>
          {blockReason && <div className={`banner${killReason ? " kill" : ""}`}><Icon name={killReason ? "stop" : "alert"} />{blockReason}</div>}
          {threadId && <ScreenView threadId={threadId} state={screen} onError={toast} />}
          {approvals.map((a) => (
            <ApprovalCard
              key={a.id}
              approval={a}
              onDone={(res) => setData((d) => (d ? { ...d, approvals: mergeApproval(d.approvals, res) } : d))}
              onError={(msg) => {
                toast(msg);
                void load();
              }}
            />
          ))}
          {!blockReason && providerProblem && (
            <div className="banner"><Icon name="alert" />{providerProblem}<OpenSettingsBtn /></div>
          )}
          {job?.status === "paused" && job.pauseReason && !blockReason && (
            <div className="banner"><Icon name="pause" />{job.pauseReason}<button className="btn solid sm" onClick={() => void control("resume")}>Fortsetzen</button></div>
          )}
          {sleepingWake && (
            <div className="sleep-chip" title="Eine neue Nachricht weckt den Thread ebenfalls.">
              <Glyph kind="moon" active />
              <span>Schläft bis {new Date(sleepingWake.at).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
              <button
                type="button"
                onClick={() =>
                  void Promise.all(wakeups.filter((w) => w.threadId === threadId).map((w) => post(`/automations/${w.id}/run`))).then(() => setTimeout(() => void reloadWakeups(), 1500))
                }
              >
                Aufwecken
              </button>
            </div>
          )}
          {(workers.length > 0 || subs.length > 0) && <WorkCard workers={workers} subs={subs} streamingId={streamingId} group={group} />}
          {isSub ? (
            <p className="sub-note">Das ist die Arbeit eines Subagents. Er meldet sein Ergebnis an {project?.name ?? "den Bot"} im Chat zurück.</p>
          ) : (
          <Composer
            disabled={Boolean(blockReason) || Boolean(threadId && !data)}
            disabledReason={killReason ? "Kill Switch aktiv" : blockReason ? "Budget erreicht" : null}
            attachments={attachments}
            onAddFiles={(f) => void addFiles(f)}
            onRemoveAttachment={(k) => setAttachments((a) => a.filter((x) => x.key !== k))}
            permission={mode === "screen" ? <PermissionPicker mode={mode} onChange={(m) => void changeMode(m)} screen={me?.settings.screenAllowed ?? false} threadId={threadId ?? null} /> : null}
            project={project}
            projects={threadId ? null : bots}
            mentionBots={group ? members : undefined}
            placeholder={group ? "Schreib an alle, oder @Name für einen Bot" : working ? undefined : project ? `Nachricht an ${project.name}` : undefined}
            onProject={threadId ? undefined : setNewProject}
            projectFileItems={
              wsFiles.length
                ? [
                    { heading: project ? `Aus „${project.name}“` : "Aus diesem Thread" },
                    ...wsFiles.slice(0, 40).map<MenuItem>((f) => ({ label: f.path, icon: "file", onClick: () => void addPath(f.path) })),
                  ]
                : []
            }
            filesMenuItems={[
              { heading: project ? `Dateien in „${project.name}“` : "Dateien dieses Threads" },
              ...(wsFiles.length ? wsFiles.slice(0, 40).map<MenuItem>((f) => ({ label: f.path, icon: "file", onClick: () => openTarget({ kind: "path", path: f.path }) })) : [{ heading: "Noch keine Dateien" }]),
              { sep: true },
              {
                label: "Alle Dateien anzeigen",
                icon: "folder",
                onClick: () => {
                  setFocus(`files:${Date.now()}`);
                  setPanelOpen(true);
                },
              },
            ]}
            onProjectClick={() => {
              setFocus(`files:${Date.now()}`);
              setPanelOpen(true);
            }}
            job={job}
            onSend={send}
            onControl={(a) => void control(a)}
          />
          )}
          <p className={`hint${job?.status === "waiting" ? " show" : ""}`}>{(job?.botId ? bots.find((b) => b.id === job.botId)?.name : project?.name) ?? "BibuWork"} wartet auf deine Freigabe.</p>
        </div>
      </div>
      <div className={`drop-ov${dragging ? " show" : ""}`}><span><Icon name="clip" />Dateien hier ablegen</span></div>
      {root && threadId &&
        createPortal(
          <ThreadPanel
            threadId={threadId}
            projectName={project?.name ?? null}
            open={open}
            openSeq={openSeq}
            filesVersion={filesVersion}
            terminal={terminal}
            box={box}
            screen={{ active: screen.active, frame: screen.frame }}
            botScreen={Boolean(project?.screen)}
            browser={browser}
            job={job}
            checkpoints={data?.checkpoints ?? []}
            focus={focus}
            onClose={() => setPanelOpen(false)}
            onOpen={openTarget}
          />,
          root,
        )}
      {root && !threadId &&
        createPortal(
          <div className="panel-view">
            <div className="idle"><Icon name="panel" /><div className="idle-t">Noch kein Thread</div><div className="idle-s">Dateien, Terminal und Browser erscheinen hier, sobald der Thread läuft.</div></div>
          </div>,
          root,
        )}
      {threadMenu.node}
      <BotDialog open={Boolean(editBot)} bot={editBot} onClose={() => setEditBot(null)} />
      <ChatBotsDialog open={Boolean(botsFor)} thread={botsFor} onClose={() => setBotsFor(null)} />
    </main>
  );
}

type Worker = { job: JobDTO; bot: BotDTO; ms: MessageDTO[]; text: string };

/** Above the chat bar while Bots work: one row per working Bot and per subagent, like a list of
 *  people you wait for. Collapses to its title. */
function WorkCard({ workers, subs, streamingId, group }: { workers: Worker[]; subs: ThreadDTO[]; streamingId: string | null; group: boolean }) {
  const [open, setOpen] = useState(true);
  const runningSubs = subs.filter((s) => s.status === "running" || s.status === "waiting" || s.status === "paused").length;
  const doneSubs = subs.length - runningSubs;
  const title = runningSubs
    ? `Wartet auf ${runningSubs === 1 ? "einen Subagent" : `${runningSubs} Subagents`}`
    : subs.length && !workers.length
      ? "Subagents fertig"
      : workers.length > 1 || group
        ? "Warten auf Antworten"
        : `${workers[0]?.bot.name ?? "Bot"} arbeitet`;
  const count = subs.length ? `${doneSubs}/${subs.length}` : workers.length > 1 ? String(workers.length) : "";
  return (
    <div className={`workcard${open ? " open" : ""}`} role="status" aria-live="polite">
      <button className="workcard-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="workcard-ring" />
        <b>{title}</b>
        <span className="spacer" />
        {count && <span className="workcard-n">{count}</span>}
        <Icon name="chev" className="chev" />
      </button>
      {open && (
        <div className="workcard-rows">
          {workers.map((w) => (
            <div key={w.job.id} className="workcard-row" style={botVars(w.bot)}>
              <Bot size={18} eyes={w.bot.eyes} shape={w.bot.shape} accessory={w.bot.accessory} mood={botMood(w.ms, w.job, streamingId)} />
              <b>{w.bot.name}</b>
              <span className="workcard-t" key={w.text}>{w.text}</span>
              <span className={`workcard-st${w.job.status === "waiting" ? " warn" : ""}`}>
                {w.job.status === "waiting" ? "Wartet auf dich" : w.job.status === "paused" ? "Pausiert" : "In Arbeit"}
                {w.job.status === "waiting" ? <Icon name="alert" /> : <span className="spin" />}
              </span>
            </div>
          ))}
          {subs.map((s) => {
            const running = s.status === "running" || s.status === "waiting" || s.status === "paused";
            return (
              <Link key={s.id} className="workcard-row sub" href={`/t/${s.id}`} title="Verlauf öffnen">
                <Icon name="flow" />
                <b>{s.title}</b>
                <span className="workcard-t plain">{s.preview || "Subagent"}</span>
                <span className={`workcard-st${s.status === "error" ? " err" : running ? "" : " ok"}`}>
                  {running ? "In Arbeit" : s.status === "error" ? "Fehler" : "Fertig"}
                  {running ? <span className="spin" /> : s.status === "error" ? <Icon name="alert" /> : <Icon name="check" />}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function OpenSettingsBtn() {
  const { openSettings } = useApp();
  return <button className="btn solid sm" onClick={() => openSettings("model")}>Einrichten</button>;
}
