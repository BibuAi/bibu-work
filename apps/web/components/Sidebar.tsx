"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { BrandMark } from "./BrandMark";
import { del, patch, post, put } from "@/lib/api";
import { initials, relTime } from "@/lib/format";
import type { ProjectDTO, ThreadDTO } from "@/lib/types";
import { useApp, type Wakeup } from "./AppContext";
import { Icon } from "./Icon";
import { Menu, useConfirm, type MenuItem } from "./ui";
import { FormDialog, type FormField } from "./FormDialog";
import { Resizer } from "./Resizer";

type Form = { title: string; fields: FormField[]; ok: string; submit: (v: Record<string, string>) => Promise<void> };

const DEFAULT_NOTE = "Mach dort weiter, wo du aufgehört hast.";

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function fmtLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.round(h / 24)} T`;
}

function sleepTarget(choice: string): Date {
  const d = new Date();
  if (choice === "1h") return new Date(Date.now() + 3600_000);
  if (choice === "4h") return new Date(Date.now() + 4 * 3600_000);
  if (choice === "abend") {
    d.setHours(18, 0, 0, 0);
    if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
    return d;
  }
  if (choice === "woche") {
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
    d.setHours(8, 0, 0, 0);
    return d;
  }
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return d;
}

type DragProps = {
  dragging: boolean;
  mark: "before" | "after" | null;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
};

type RowProps = { t: ThreadDTO; free: boolean; active: boolean; unread: boolean; two: boolean; projectName: string; items: MenuItem[]; drag: DragProps };

type Group = "pinned" | "free" | `p:${string}`;
type DropTarget = { group: Group; id: string | null; after: boolean };

function ThreadRow({ t, free, active, unread, two, projectName, items, drag }: RowProps) {
  const working = t.status === "running";
  const paused = t.status === "paused" || t.status === "waiting";
  const prev = useRef(t.status);
  const [settle, setSettle] = useState(false);
  useEffect(() => {
    const was = prev.current;
    prev.current = t.status;
    if (was === "running" && t.status === "idle") {
      setSettle(true);
      const timer = setTimeout(() => setSettle(false), 2400);
      return () => clearTimeout(timer);
    }
  }, [t.status]);
  const icon = working ? (
    <span className="spin" />
  ) : paused ? (
    <i className="qdot" />
  ) : t.status === "error" ? (
    <Icon name="alert" className="err-ic" />
  ) : settle ? (
    <Icon name="check" />
  ) : unread && !active ? (
    <i className="udot" />
  ) : t.pinned ? (
    <Icon name="pin" className="pin-ic" />
  ) : null;
  return (
    <div
      className={`chat-row${active ? " active" : ""}${working ? " working" : ""}${paused ? " waiting" : ""}${unread && !active ? " unread" : ""}${settle ? " settle" : ""}${drag.dragging ? " dragging" : ""}${drag.mark ? ` drop-${drag.mark}` : ""}`}
      draggable
      onDragStart={drag.onDragStart}
      onDragOver={drag.onDragOver}
      onDrop={drag.onDrop}
      onDragEnd={drag.onDragEnd}
    >
      <Link className={`chat${free ? " free" : ""}${two ? " two" : ""}`} href={`/t/${t.id}`}>
        <span className={`st${icon ? " on" : ""}`}>{icon}</span>
        {two ? (
          <span className="item-col">
            <span className="item-text">{t.title}</span>
            <span className="sub">{projectName}</span>
          </span>
        ) : (
          <span className="item-text">{t.title}</span>
        )}
      </Link>
      <span className="when">{t.status === "waiting" ? "Freigabe" : paused ? "Pausiert" : working ? "" : relTime(t.lastActivityAt)}</span>
      <div className="row-btns">
        <Menu align="right" items={items} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr" title="Mehr"><Icon name="more" /></button>} />
      </div>
    </div>
  );
}

export function Sidebar() {
  const { me, threads, projects, jobs, setSideOpen, setSearchOpen, openSettings, reloadProjects, toast, prefs, wakeups, reloadWakeups, seen } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(null);
  const [moreOpen, setMoreOpen] = useState(() => ["/workflows", "/automations", "/extensions", "/monitor"].some((p) => pathname.startsWith(p)));
  const [openProjects, setOpenProjects] = useState<Record<string, boolean>>({});
  const [wkOpen, setWkOpen] = useState(false);
  const [slOpen, setSlOpen] = useState(false);
  const [bootAt] = useState(() => new Date().toISOString());
  const now = useNow(15_000);
  const { confirm, node: confirmNode } = useConfirm();

  const activeId = pathname.startsWith("/t/") ? pathname.slice(3) : null;
  const activeThread = threads.find((t) => t.id === activeId);
  const activeProject = pathname.startsWith("/p/") ? pathname.slice(3) : (activeThread?.projectId ?? null);
  const flat = prefs.sideMode === "flat";

  const sleepingIds = useMemo(() => new Set(wakeups.map((w) => w.threadId)), [wakeups]);
  const awake = useMemo(() => threads.filter((t) => !sleepingIds.has(t.id) || t.status === "running" || t.status === "paused" || t.status === "waiting"), [threads, sleepingIds]);
  const sleeping = useMemo(() => {
    const out: Array<{ w: Wakeup; t: ThreadDTO }> = [];
    for (const w of wakeups) {
      const t = threads.find((x) => x.id === w.threadId);
      if (t && t.status !== "running" && t.status !== "paused" && t.status !== "waiting" && !out.some((o) => o.t.id === t.id)) out.push({ w, t });
    }
    return out;
  }, [wakeups, threads]);
  const pinned = useMemo(() => awake.filter((t) => t.pinned), [awake]);
  const free = useMemo(() => awake.filter((t) => !t.pinned && (flat || !t.projectId)), [awake, flat]);
  const working = useMemo(() => threads.filter((t) => t.status === "running"), [threads]);
  const active = useMemo(() => threads.filter((t) => t.status === "running" || t.status === "paused" || t.status === "waiting"), [threads]);

  const pName = (t: ThreadDTO) => projects.find((p) => p.id === t.projectId)?.name ?? "Ohne Projekt";
  const isUnread = (t: ThreadDTO) => {
    if (t.status !== "idle") return false;
    const base = new Date(seen[t.id] ?? bootAt).getTime();
    return new Date(t.lastActivityAt).getTime() - base > 1500;
  };

  const navTo = (href: string) => {
    router.push(href);
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
  };

  const threadMenu = (t: ThreadDTO): MenuItem[] => {
    const own = wakeups.filter((w) => w.threadId === t.id);
    const sleepItems: MenuItem[] = own.length
      ? [
          {
            label: "Jetzt aufwecken",
            icon: "play",
            onClick: () =>
              void Promise.all(own.map((w) => post(`/automations/${w.id}/run`))).then(() => {
                toast(`„${t.title}“ wird geweckt`);
                setTimeout(() => void reloadWakeups(), 1500);
              }),
          },
          { label: "Nicht mehr schlafen", icon: "x", onClick: () => void Promise.all(own.map((w) => del(`/automations/${w.id}`))).then(() => reloadWakeups()) },
        ]
      : [
          {
            label: "Schlafen lassen",
            icon: "moon",
            onClick: () => {
              if (t.status === "running") return toast("Dieser Thread arbeitet gerade.");
              setForm({
                title: "Schlafen lassen",
                ok: "Schlafen lassen",
                fields: [
                  { key: "when", label: "Wieder melden", type: "select", options: [["1h", "In 1 Stunde"], ["4h", "In 4 Stunden"], ["abend", "Um 18 Uhr"], ["morgen", "Morgen früh um 8 Uhr"], ["woche", "Nächsten Montag um 8 Uhr"]] },
                  { key: "note", label: "Was dann zu tun ist (optional)", type: "textarea", placeholder: "Zum Beispiel: Prüfe, ob die Antwort vom Vermieter da ist." },
                ],
                submit: async (v) => {
                  const at = sleepTarget(v.when ?? "morgen");
                  await post("/automations", { kind: "wake", name: `Schläft: ${t.title}`.slice(0, 120), enabled: true, config: { at: at.toISOString(), threadId: t.id, note: v.note?.trim() || DEFAULT_NOTE } });
                  await reloadWakeups();
                  toast(`Schläft bis ${at.toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`);
                },
              });
            },
          },
        ];
    return [
      {
        label: "Umbenennen",
        icon: "edit",
        onClick: () => setForm({ title: "Thread umbenennen", ok: "Speichern", fields: [{ key: "title", label: "Titel", value: t.title, required: true }], submit: async (v) => void (await patch(`/threads/${t.id}`, { title: v.title })) }),
      },
      { label: t.pinned ? "Lospinnen" : "Anpinnen", icon: "pin", onClick: () => void patch(`/threads/${t.id}`, { pinned: !t.pinned }) },
      ...sleepItems,
      { sep: true },
      { heading: "Verschieben nach" },
      ...projects.map<MenuItem>((p) => ({ label: p.name, checked: t.projectId === p.id, onClick: () => void patch(`/threads/${t.id}`, { projectId: p.id }).then(() => toast(`Nach „${p.name}“ verschoben`)) })),
      { label: "Kein Projekt", checked: t.projectId === null, onClick: () => void patch(`/threads/${t.id}`, { projectId: null }) },
      { sep: true },
      {
        label: "Löschen",
        icon: "trash",
        danger: true,
        onClick: () =>
          confirm("Thread löschen", `„${t.title}“ wird mit allen Nachrichten gelöscht. Dateien in Projekten bleiben erhalten.`, "Löschen", () => {
            void del(`/threads/${t.id}`).then(() => {
              void reloadWakeups();
              if (pathname === `/t/${t.id}`) router.push("/");
            });
          }),
      },
    ];
  };

  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);

  const groupList = (g: Group): ThreadDTO[] => (g === "pinned" ? pinned : g === "free" ? free : awake.filter((t) => t.projectId === g.slice(2) && !t.pinned));

  const applyDrop = async (id: string, target: DropTarget) => {
    const moving = threads.find((t) => t.id === id);
    if (!moving) return;
    const list = groupList(target.group).filter((t) => t.id !== id);
    const at = target.id === null ? list.length : Math.max(0, list.findIndex((t) => t.id === target.id) + (target.after ? 1 : 0));
    const ordered = [...list.slice(0, at), moving, ...list.slice(at)].map((t) => t.id);
    try {
      if (target.group === "pinned" && !moving.pinned) await patch(`/threads/${id}`, { pinned: true });
      else if (target.group === "free" && (moving.pinned || (!flat && moving.projectId !== null))) await patch(`/threads/${id}`, flat ? { pinned: false } : { pinned: false, projectId: null });
      else if (target.group.startsWith("p:") && (moving.pinned || moving.projectId !== target.group.slice(2))) await patch(`/threads/${id}`, { pinned: false, projectId: target.group.slice(2) });
      await put("/threads/order", { ids: ordered });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Verschieben fehlgeschlagen");
    }
  };

  const dragFor = (t: ThreadDTO, group: Group): DragProps => ({
    dragging: dragId === t.id,
    mark: drop && drop.id === t.id && dragId !== t.id ? (drop.after ? "after" : "before") : null,
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", t.id);
      setDragId(t.id);
    },
    onDragOver: (e) => {
      if (!dragId) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      const b = e.currentTarget.getBoundingClientRect();
      const after = e.clientY > b.top + b.height / 2;
      if (!drop || drop.id !== t.id || drop.after !== after || drop.group !== group) setDrop({ group, id: t.id, after });
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = dragId;
      const target = drop;
      setDragId(null);
      setDrop(null);
      if (id && target && id !== target.id) void applyDrop(id, target);
    },
    onDragEnd: () => {
      setDragId(null);
      setDrop(null);
    },
  });

  const zone = (group: Group) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragId) return;
      e.preventDefault();
      if (!drop || drop.group !== group || drop.id !== null) setDrop({ group, id: null, after: true });
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = dragId;
      const target = drop;
      setDragId(null);
      setDrop(null);
      if (id && target) void applyDrop(id, target);
    },
  });

  const row = (t: ThreadDTO, inProject: boolean, group: Group) => (
    <ThreadRow key={t.id} t={t} free={!inProject} active={t.id === activeId} unread={isUnread(t)} two={flat && prefs.pTag} projectName={pName(t)} items={threadMenu(t)} drag={dragFor(t, group)} />
  );

  const projectMenu = (p: ProjectDTO): MenuItem[] => [
    { label: "Neuer Thread hier", icon: "plus", onClick: () => navTo(`/p/${p.id}`) },
    {
      label: "Umbenennen",
      icon: "edit",
      onClick: () => setForm({ title: "Projekt umbenennen", ok: "Speichern", fields: [{ key: "name", label: "Name", value: p.name, required: true }], submit: async (v) => void (await patch(`/projects/${p.id}`, { name: v.name })) }),
    },
    {
      label: "Anweisungen bearbeiten",
      icon: "file",
      onClick: () =>
        setForm({
          title: "Anweisungen für das Projekt",
          ok: "Speichern",
          fields: [{ key: "instructions", label: "Diese Anweisungen bekommt der Agent in jedem Thread des Projekts", type: "textarea", value: p.instructions }],
          submit: async (v) => void (await patch(`/projects/${p.id}`, { instructions: v.instructions })),
        }),
    },
    { sep: true },
    {
      label: "Projekt löschen",
      icon: "trash",
      danger: true,
      onClick: () =>
        confirm("Projekt löschen", `„${p.name}“ und alle Dateien im Projektordner werden gelöscht. Die Threads bleiben ohne Projekt erhalten.`, "Löschen", () => {
          void del(`/projects/${p.id}`).then(() => {
            void reloadProjects();
            toast("Projekt gelöscht");
            if (pathname === `/p/${p.id}`) router.push("/");
          });
        }),
    },
  ];

  const newProject = () =>
    setForm({
      title: "Neues Projekt",
      ok: "Anlegen",
      fields: [
        { key: "name", label: "Name", placeholder: "Zum Beispiel Steuer 2026", required: true },
        { key: "instructions", label: "Anweisungen (optional)", type: "textarea", placeholder: "Was soll der Agent in diesem Projekt immer beachten?" },
        {
          key: "private",
          label: "Privat",
          type: "select",
          options: [
            ["no", "Normal"],
            ["yes", "Privat: Dateien und Arbeit nur auf privat Runnern ohne Internet"],
          ],
          hint: "Lässt sich später nicht ändern.",
        },
      ],
      submit: async (v) => {
        const p = await post<ProjectDTO>("/projects", { name: v.name, instructions: v.instructions ?? "", private: v.private === "yes" });
        await reloadProjects();
        router.push(`/p/${p.id}`);
      },
    });

  const logout = async () => {
    await post("/auth/sign-out", {});
    location.href = "/login";
  };

  const conn = me?.provider === "chatgpt" ? "ChatGPT verbunden" : me?.provider === "anthropic" ? "Anthropic API" : me?.provider === "openai" ? "OpenAI kompatibel" : "Kein Modell";

  return (
    <aside className="side" aria-label="Navigation">
      <Resizer cssVar="--side-w" storageKey="bibu.w.side" defaultWidth={248} min={200} keepFree={720} edge="right" label="Breite der Navigation ändern" />
      <div className="side-in">
        <div className="brand">
          <div className="brand-lockup"><BrandMark size={24} /><span className="wordmark"><b>Bibu</b><i>Work</i></span></div>
          <button className="icon-btn" onClick={() => setSideOpen(false)} aria-label="Seitenleiste schließen" title="Seitenleiste schließen"><Icon name="sidebar" /></button>
        </div>
        <button className={`nav-new${pathname === "/" ? " on" : ""}`} onClick={() => navTo("/")}><Icon name="plus" />Neuer Thread<kbd>Strg N</kbd></button>
        <button className="nav-new" onClick={() => setSearchOpen(true)}><Icon name="search" />Suchen<kbd>Strg K</kbd></button>
        <button className="nav-new" id="moreBtn" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}><Icon name="more" />Mehr<Icon name="chev" className="more-chev" /></button>
        <div className={`nav-more${moreOpen ? " open" : ""}`} inert={!moreOpen}>
          <div>
            {([["/workflows", "flow", "Workflows"], ["/automations", "clock", "Automatisierungen"], ["/extensions", "plug", "Erweiterungen"], ["/monitor", "monitor", "Monitor"]] as const).map(([href, icon, label]) => (
              <button key={href} className={`nav-new sub${pathname.startsWith(href) ? " on" : ""}`} onClick={() => navTo(href)}><Icon name={icon} />{label}</button>
            ))}
          </div>
        </div>

        <div className="side-scroll">
          {pinned.length > 0 && (
            <>
              <div className="nav-head"><span>Angepinnt</span></div>
              <div className={`flat-list sb-drop${drop?.group === "pinned" && drop.id === null ? " over" : ""}`} {...zone("pinned")}>{pinned.map((t) => row(t, false, "pinned"))}</div>
            </>
          )}
          <div className="nav-head">
            <span>Projekte</span>
            <button className="icon-btn sm" onClick={newProject} aria-label="Neues Projekt" title="Neues Projekt"><Icon name="plus" /></button>
          </div>
          {projects.length === 0 && <div className="nav-head" style={{ marginTop: 0, fontWeight: 400 }}><span>Noch keine Projekte</span></div>}
          {projects.map((p) => {
            const list = flat ? [] : awake.filter((t) => t.projectId === p.id && !t.pinned);
            const isOpen = !flat && (openProjects[p.id] ?? (activeProject === p.id || list.length < 4));
            return (
              <div key={p.id} className={`proj${isOpen ? " open" : ""}${activeProject === p.id ? " current" : ""}`}>
                <div className="proj-head">
                  <button className="proj-row" onClick={() => (flat ? navTo(`/p/${p.id}`) : setOpenProjects((o) => ({ ...o, [p.id]: !isOpen })))}>
                    {flat ? <Icon name="folder" className="pc flat" /> : <Icon name="chev" className="pc" />}
                    <span className="item-text">{p.name}</span>
                  </button>
                  <div className="row-btns">
                    <button className="icon-btn sm" onClick={() => navTo(`/p/${p.id}`)} aria-label="Neuer Thread im Projekt" title="Neuer Thread im Projekt"><Icon name="plus" /></button>
                    <Menu align="right" items={projectMenu(p)} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr" title="Mehr"><Icon name="more" /></button>} />
                  </div>
                </div>
                <div className="proj-wrap">
                  <div className={`proj-clip sb-drop${drop?.group === `p:${p.id}` && drop.id === null ? " over" : ""}`} {...zone(`p:${p.id}`)}>{list.map((t) => row(t, true, `p:${p.id}`))}</div>
                </div>
              </div>
            );
          })}
          <div className="nav-head"><span>Threads</span></div>
          <div className={`flat-list sb-drop${drop?.group === "free" && drop.id === null ? " over" : ""}`} {...zone("free")}>
            {free.map((t) => row(t, false, "free"))}
            {free.length === 0 && <div className="nav-head" style={{ marginTop: 0, fontWeight: 400 }}><span>Noch keine Threads</span></div>}
          </div>
        </div>

        <div className={`wk slim${sleeping.length ? " show" : ""}${slOpen && sleeping.length ? " open" : ""}`}>
          <div className="wk-in">
            <div className="wk-box">
              <div className="wk-listw">
                <div className="wk-list" inert={!slOpen}>
                  {sleeping.map(({ w, t }) => (
                    <button key={t.id} className={`wk-row${t.id === activeId ? " on" : ""}`} onClick={() => navTo(`/t/${t.id}`)}>
                      <Icon name="moon" />
                      <span className="item-col">
                        <span className="item-text">{t.title}</span>
                        <span className="sub">{w.note && w.note !== DEFAULT_NOTE ? w.note : pName(t)}</span>
                      </span>
                      <span className="sl-t">{fmtLeft(new Date(w.at).getTime() - now)}</span>
                    </button>
                  ))}
                </div>
              </div>
              <button className="wk-head" aria-expanded={slOpen} onClick={() => setSlOpen(!slOpen)}>
                <Icon name="moon" />
                <span className="wk-t">Schläft</span>
                <span className="wk-n">{sleeping.length}</span>
                <Icon name="chev" className="chev" />
              </button>
            </div>
          </div>
        </div>

        <div className={`wk${active.length ? " show" : ""}${wkOpen && active.length ? " open" : ""}`}>
          <div className="wk-in">
            <div className="wk-box">
              <div className="wk-listw">
                <div className="wk-list" inert={!wkOpen}>
                  {active.map((t) => {
                    const job = jobs[t.id];
                    const paused = t.status === "paused" || t.status === "waiting";
                    return (
                      <button key={t.id} className={`wk-row${paused ? " waiting" : ""}${t.id === activeId ? " on" : ""}`} onClick={() => navTo(`/t/${t.id}`)}>
                        {paused ? <span className="qdot-sm" /> : <span className="spin" />}
                        <span className="item-col">
                          <span className="item-text">{t.title}</span>
                          <span className="sub">{t.status === "waiting" ? "Wartet auf deine Freigabe" : paused && job?.pauseReason ? job.pauseReason : pName(t)}</span>
                        </span>
                        <span className="sl-t">{t.status === "waiting" ? "Freigabe" : paused ? "Pausiert" : job && job.step > 0 ? `Schritt ${job.step}` : ""}</span>
                      </button>
                    );
                  })}
                  <button className="wk-row wk-more" onClick={() => navTo("/monitor")}>
                    <Icon name="monitor" />
                    <span className="item-col"><span className="item-text">Im Monitor öffnen</span></span>
                  </button>
                </div>
              </div>
              <button className="wk-head" aria-expanded={wkOpen} onClick={() => setWkOpen(!wkOpen)}>
                {working.length ? <span className="spin" /> : <span className="qdot-sm" />}
                <span className="wk-t">{working.length ? "Arbeitet" : "Pausiert"}</span>
                <span className="wk-n">{active.length}</span>
                <Icon name="chev" className="chev" />
              </button>
            </div>
          </div>
        </div>

        <div className="side-foot">
          <Menu
            dir="up"
            align="left"
            items={[
              { label: "Nutzung", icon: "chart", onClick: () => navTo("/usage") },
              { label: "Memory", icon: "brain", onClick: () => navTo("/memory") },
              { label: "Monitor", icon: "monitor", onClick: () => navTo("/monitor") },
              ...(me?.user.role === "admin" ? [{ label: "Admin", icon: "shield" as const, onClick: () => navTo("/admin") }] : []),
              { sep: true },
              { label: "Einstellungen", icon: "gear", onClick: () => openSettings() },
              { label: "Tastenkürzel", icon: "keys", onClick: () => openSettings("keys") },
              { sep: true },
              { label: "Abmelden", icon: "logout", onClick: () => void logout() },
            ]}
            trigger={({ onClick, open }) => (
              <button className="account" onClick={onClick} aria-haspopup="menu" aria-expanded={open}>
                <span className="avatar">{initials(me?.user.name ?? "")}</span>
                <span className="account-text">
                  <span className="account-name" style={{ display: "block" }}>{me?.user.name ?? "…"}</span>
                  <span className="account-sub"><span className={`dot${me?.provider ? " ok" : ""}`} />{conn}</span>
                </span>
              </button>
            )}
          />
        </div>
      </div>
      {confirmNode}
      <FormDialog open={Boolean(form)} title={form?.title ?? ""} fields={form?.fields ?? []} okLabel={form?.ok ?? "OK"} onClose={() => setForm(null)} onSubmit={async (v) => { if (form) await form.submit(v); }} />
    </aside>
  );
}
