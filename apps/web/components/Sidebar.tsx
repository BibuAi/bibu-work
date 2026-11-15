"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { del, patch, post } from "@/lib/api";
import { initials, relTime } from "@/lib/format";
import type { ProjectDTO, ThreadDTO } from "@/lib/types";
import { useApp } from "./AppContext";
import { Icon } from "./Icon";
import { Menu, useConfirm } from "./ui";
import { FormDialog, type FormField } from "./FormDialog";

type Form = { title: string; fields: FormField[]; ok: string; submit: (v: Record<string, string>) => Promise<void> };

function ThreadRow({ t, free, active, onMenu }: { t: ThreadDTO; free: boolean; active: boolean; onMenu: ReturnType<typeof useThreadMenu> }) {
  const working = t.status === "running";
  const paused = t.status === "paused";
  return (
    <div className={`chat-row${active ? " active" : ""}${working ? " working" : ""}${paused ? " waiting" : ""}`}>
      <Link className={`chat${free ? " free" : ""}`} href={`/t/${t.id}`}>
        <span className={`st${working || paused || t.pinned || t.status === "error" ? " on" : ""}`}>
          {working ? <span className="spin" /> : paused ? <span className="qdot" /> : t.status === "error" ? <Icon name="alert" /> : t.pinned ? <Icon name="pin" className="pin-ic" /> : null}
        </span>
        <span className="item-text">{t.title}</span>
      </Link>
      <span className="when">{paused ? "Pausiert" : working ? "" : relTime(t.lastActivityAt)}</span>
      <div className="row-btns">
        <Menu
          align="right"
          items={onMenu(t)}
          trigger={({ onClick }) => (
            <button className="icon-btn sm" onClick={onClick} aria-label="Mehr" title="Mehr"><Icon name="more" /></button>
          )}
        />
      </div>
    </div>
  );
}

function useThreadMenu(setForm: (f: Form | null) => void, confirm: ReturnType<typeof useConfirm>["confirm"]) {
  const { projects, toast } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  return (t: ThreadDTO) => [
    {
      label: "Umbenennen",
      icon: "edit" as const,
      onClick: () =>
        setForm({
          title: "Thread umbenennen",
          ok: "Speichern",
          fields: [{ key: "title", label: "Titel", value: t.title, required: true }],
          submit: async (v) => {
            await patch(`/threads/${t.id}`, { title: v.title });
          },
        }),
    },
    { label: t.pinned ? "Lospinnen" : "Anpinnen", icon: "pin" as const, onClick: () => void patch(`/threads/${t.id}`, { pinned: !t.pinned }) },
    { sep: true as const },
    { heading: "Verschieben nach" },
    ...projects.map((p) => ({ label: p.name, checked: t.projectId === p.id, onClick: () => void patch(`/threads/${t.id}`, { projectId: p.id }).then(() => toast(`Nach „${p.name}“ verschoben`)) })),
    { label: "Kein Projekt", checked: t.projectId === null, onClick: () => void patch(`/threads/${t.id}`, { projectId: null }) },
    { sep: true as const },
    {
      label: "Löschen",
      icon: "trash" as const,
      danger: true,
      onClick: () =>
        confirm("Thread löschen", `„${t.title}“ wird mit allen Nachrichten gelöscht. Dateien in Projekten bleiben erhalten.`, "Löschen", () => {
          void del(`/threads/${t.id}`).then(() => {
            if (pathname === `/t/${t.id}`) router.push("/");
          });
        }),
    },
  ];
}

export function Sidebar() {
  const { me, threads, projects, jobs, sideOpen, setSideOpen, setSearchOpen, openSettings, reloadProjects, toast } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(null);
  const [moreOpen, setMoreOpen] = useState(() => ["/workflows", "/automations", "/extensions", "/monitor"].some((p) => pathname.startsWith(p)));
  const [openProjects, setOpenProjects] = useState<Record<string, boolean>>({});
  const { confirm, node: confirmNode } = useConfirm();
  const threadMenu = useThreadMenu(setForm, confirm);

  const pinned = useMemo(() => threads.filter((t) => t.pinned), [threads]);
  const free = useMemo(() => threads.filter((t) => !t.pinned && !t.projectId), [threads]);
  const working = useMemo(() => threads.filter((t) => t.status === "running"), [threads]);
  const active = useMemo(() => threads.filter((t) => t.status === "running" || t.status === "paused"), [threads]);
  const [wkOpen, setWkOpen] = useState(false);
  const activeId = pathname.startsWith("/t/") ? pathname.slice(3) : null;
  const activeThread = threads.find((t) => t.id === activeId);
  const activeProject = pathname.startsWith("/p/") ? pathname.slice(3) : (activeThread?.projectId ?? null);

  const projectMenu = (p: ProjectDTO) => [
    { label: "Neuer Thread hier", icon: "plus" as const, onClick: () => router.push(`/p/${p.id}`) },
    {
      label: "Umbenennen",
      icon: "edit" as const,
      onClick: () =>
        setForm({ title: "Projekt umbenennen", ok: "Speichern", fields: [{ key: "name", label: "Name", value: p.name, required: true }], submit: async (v) => void (await patch(`/projects/${p.id}`, { name: v.name })) }),
    },
    {
      label: "Anweisungen bearbeiten",
      icon: "file" as const,
      onClick: () =>
        setForm({
          title: "Anweisungen für das Projekt",
          ok: "Speichern",
          fields: [{ key: "instructions", label: "Diese Anweisungen bekommt der Agent in jedem Thread des Projekts", type: "textarea", value: p.instructions }],
          submit: async (v) => void (await patch(`/projects/${p.id}`, { instructions: v.instructions })),
        }),
    },
    { sep: true as const },
    {
      label: "Projekt löschen",
      icon: "trash" as const,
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
      ],
      submit: async (v) => {
        const p = await post<ProjectDTO>("/projects", { name: v.name, instructions: v.instructions ?? "" });
        await reloadProjects();
        router.push(`/p/${p.id}`);
      },
    });

  const navTo = (href: string) => {
    router.push(href);
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
  };

  const logout = async () => {
    await post("/auth/sign-out", {});
    location.href = "/login";
  };

  const conn = me?.provider === "chatgpt" ? "ChatGPT verbunden" : me?.provider === "anthropic" ? "Anthropic API" : me?.provider === "openai" ? "OpenAI kompatibel" : "Kein Modell";

  return (
    <aside className="side" aria-label="Navigation">
      <div className="side-in">
        <div className="brand">
          <div className="wordmark"><b>Bibu</b><i>Work</i></div>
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
              <div className="flat-list">
                {pinned.map((t) => <ThreadRow key={t.id} t={t} free active={t.id === activeId} onMenu={threadMenu} />)}
              </div>
            </>
          )}
          <div className="nav-head">
            <span>Projekte</span>
            <button className="icon-btn sm" onClick={newProject} aria-label="Neues Projekt" title="Neues Projekt"><Icon name="plus" /></button>
          </div>
          {projects.length === 0 && <div className="nav-head" style={{ marginTop: 0, fontWeight: 400 }}><span>Noch keine Projekte</span></div>}
          {projects.map((p) => {
            const list = threads.filter((t) => t.projectId === p.id && !t.pinned);
            const isOpen = openProjects[p.id] ?? (activeProject === p.id || list.length < 4);
            return (
              <div key={p.id} className={`proj${isOpen ? " open" : ""}${activeProject === p.id ? " current" : ""}`}>
                <div className="proj-head">
                  <button className="proj-row" onClick={() => setOpenProjects((o) => ({ ...o, [p.id]: !isOpen }))}>
                    <Icon name="chev" className="pc" />
                    <span className="item-text">{p.name}</span>
                  </button>
                  <div className="row-btns">
                    <button className="icon-btn sm" onClick={() => navTo(`/p/${p.id}`)} aria-label="Neuer Thread im Projekt" title="Neuer Thread im Projekt"><Icon name="plus" /></button>
                    <Menu align="right" items={projectMenu(p)} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr" title="Mehr"><Icon name="more" /></button>} />
                  </div>
                </div>
                <div className="proj-wrap">
                  <div className="proj-clip">
                    {list.map((t) => <ThreadRow key={t.id} t={t} free={false} active={t.id === activeId} onMenu={threadMenu} />)}
                  </div>
                </div>
              </div>
            );
          })}
          <div className="nav-head"><span>Threads</span></div>
          <div className="flat-list">
            {free.map((t) => <ThreadRow key={t.id} t={t} free active={t.id === activeId} onMenu={threadMenu} />)}
            {free.length === 0 && <div className="nav-head" style={{ marginTop: 0, fontWeight: 400 }}><span>Noch keine Threads</span></div>}
          </div>
        </div>

        <div className={`wk${active.length ? " show" : ""}${wkOpen && active.length ? " open" : ""}`}>
          <div className="wk-in">
            <div className="wk-box">
              <div className="wk-listw">
                <div className="wk-list" inert={!wkOpen}>
                  {active.map((t) => {
                    const job = jobs[t.id];
                    const paused = t.status === "paused";
                    const project = projects.find((p) => p.id === t.projectId);
                    return (
                      <button key={t.id} className={`wk-row${paused ? " waiting" : ""}${t.id === activeId ? " on" : ""}`} onClick={() => navTo(`/t/${t.id}`)}>
                        {paused ? <span className="qdot-sm" /> : <span className="spin" />}
                        <span className="item-col">
                          <span className="item-text">{t.title}</span>
                          <span className="sub">{paused && job?.pauseReason ? job.pauseReason : (project?.name ?? "Ohne Projekt")}</span>
                        </span>
                        <span className="sl-t">{paused ? "Pausiert" : job && job.step > 0 ? `Schritt ${job.step}` : ""}</span>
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
