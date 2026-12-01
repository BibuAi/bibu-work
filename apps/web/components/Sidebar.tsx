"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { BrandMark } from "./BrandMark";
import { BotAvatar, BotStack } from "./BotAvatar";
import { patch, post } from "@/lib/api";
import { initials, relTime } from "@/lib/format";
import type { BotDTO, ThreadDTO } from "@/lib/types";
import { useApp, type Wakeup } from "./AppContext";
import { Icon } from "./Icon";
import { Menu, useContextMenu, type MenuItem } from "./ui";
import { DEFAULT_NOTE, useThreadMenu } from "./useThreadMenu";
import { SETTINGS_NAV, settingsSection } from "@/lib/settingsNav";
import { Resizer } from "./Resizer";
import { BotDialog } from "./bots/BotDialog";
import { ChatBotsDialog, NewChatDialog, useBotNav } from "./bots/ChatDialogs";

// The sidebar is one list like a messenger: the private chat with every Bot and the chats about
// topics, mixed and sorted by their newest message.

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

/** One entry of the list: the private chat with a Bot (maybe not opened yet) or a chat. */
type Entry = { key: string; kind: "dm"; bot: BotDTO; t: ThreadDTO | null } | { key: string; kind: "chat"; t: ThreadDTO; members: BotDTO[] };

function entryTime(e: Entry): string {
  return e.t?.lastActivityAt ?? "";
}

function useJustDone(status: ThreadDTO["status"] | undefined): boolean {
  const prev = useRef(status);
  const [settle, setSettle] = useState(false);
  useEffect(() => {
    const was = prev.current;
    prev.current = status;
    if (was === "running" && status === "idle") {
      setSettle(true);
      const timer = setTimeout(() => setSettle(false), 2400);
      return () => clearTimeout(timer);
    }
  }, [status]);
  return settle;
}

function Row({ e, active, unread, busy, items, onOpen, onContext }: { e: Entry; active: boolean; unread: boolean; busy: boolean; items: MenuItem[]; onOpen?: () => void; onContext: (ev: React.MouseEvent) => void }) {
  const status = e.t?.status ?? "idle";
  const working = busy || status === "running";
  const waiting = status === "waiting" || status === "paused";
  const settle = useJustDone(status);
  const title = e.kind === "dm" ? e.bot.name : e.t.title;
  const preview = working
    ? "arbeitet …"
    : waiting
      ? status === "waiting"
        ? "wartet auf deine Freigabe"
        : "pausiert"
      : e.t?.preview || (e.kind === "dm" ? e.bot.label || (e.bot.primary ? "Haupt-Bot" : "Schreib eine Nachricht") : e.t.topic || e.members.map((m) => m.name).join(", "));
  const avatar =
    e.kind === "dm" ? (
      <BotAvatar bot={e.bot} size={38} />
    ) : (
      <span className="chat-tile">
        <span className="chat-hash">#</span>
        <span className="chat-tile-av">{e.members.length > 1 ? <BotStack bots={e.members} size={14} max={3} /> : <BotAvatar bot={e.members[0]} size={15} />}</span>
      </span>
    );
  const inner = (
    <>
      <span className="row-av">
        {avatar}
        {working && <i className="row-live" />}
      </span>
      <span className="row-main">
        <span className="row-top">
          <span className="row-title">{title}</span>
          {e.kind === "dm" && e.bot.primary && <span className="row-badge">Haupt</span>}
          {e.t?.pinned && <Icon name="pin" className="row-pin" />}
          <span className="row-time">{e.t && !working ? relTime(e.t.lastActivityAt) : ""}</span>
        </span>
        <span className={`row-sub${working ? " live" : ""}${waiting ? " wait" : ""}`}>
          <span className="row-preview">{preview}</span>
          {settle ? <Icon name="check" className="row-ok" /> : unread && !active ? <i className="row-unread" /> : null}
        </span>
      </span>
    </>
  );
  return (
    <div className={`list-row${active ? " active" : ""}${unread && !active ? " unread" : ""}`} onContextMenu={onContext}>
      {e.t && e.kind === "chat" ? (
        <Link className="list-hit" href={`/t/${e.t.id}`}>
          {inner}
        </Link>
      ) : (
        <button className="list-hit" onClick={onOpen}>
          {inner}
        </button>
      )}
      <div className="list-more">
        <Menu align="right" items={items} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr" title="Mehr"><Icon name="more" /></button>} />
      </div>
    </div>
  );
}

export function Sidebar() {
  const { me, threads, bots, jobs, setSideOpen, setSearchOpen, reloadProjects, wakeups, seen } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [moreOpen, setMoreOpen] = useState(() => ["/workflows", "/automations", "/extensions", "/monitor"].some((p) => pathname.startsWith(p)));
  const [slOpen, setSlOpen] = useState(false);
  const [bootAt] = useState(() => new Date().toISOString());
  const now = useNow(15_000);
  const [botDialog, setBotDialog] = useState<{ bot: BotDTO | null } | null>(null);
  const [newChat, setNewChat] = useState<{ preset?: string[] } | null>(null);
  const [botsFor, setBotsFor] = useState<ThreadDTO | null>(null);
  const tm = useThreadMenu({ onBots: setBotsFor, onEditBot: (id) => setBotDialog({ bot: bots.find((b) => b.id === id) ?? null }) });
  const ctx = useContextMenu();
  const nav = useBotNav();

  useEffect(() => {
    const open = () => setNewChat({});
    window.addEventListener("bibu:new-chat", open);
    return () => window.removeEventListener("bibu:new-chat", open);
  }, []);

  const inSettings = pathname.startsWith("/settings");
  const settingsId = settingsSection(pathname.split("/")[2]);
  const activeId = pathname.startsWith("/t/") ? pathname.slice(3) : null;

  const sleepingIds = useMemo(() => new Set(wakeups.map((w) => w.threadId)), [wakeups]);
  const sleeping = useMemo(() => {
    const out: Array<{ w: Wakeup; t: ThreadDTO }> = [];
    for (const w of wakeups) {
      const t = threads.find((x) => x.id === w.threadId);
      if (t && t.status !== "running" && t.status !== "paused" && t.status !== "waiting" && !out.some((o) => o.t.id === t.id)) out.push({ w, t });
    }
    return out;
  }, [wakeups, threads]);

  /** A Bot works when one of its jobs runs anywhere (also in other chats or as subagent). */
  const busyBots = useMemo(() => {
    const s = new Set<string>();
    for (const t of threads) {
      if (t.status !== "running") continue;
      const id = jobs[t.id]?.botId ?? t.projectId;
      if (id) s.add(id);
    }
    return s;
  }, [threads, jobs]);

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    const dms = new Map<string, ThreadDTO>();
    for (const t of threads) if (t.kind === "dm" && t.projectId && !dms.has(t.projectId)) dms.set(t.projectId, t);
    for (const b of bots) if (!b.hidden) out.push({ key: `b-${b.id}`, kind: "dm", bot: b, t: dms.get(b.id) ?? null });
    for (const t of threads) {
      if (t.kind !== "chat" || t.parentThreadId) continue;
      if (sleepingIds.has(t.id) && t.status === "idle") continue;
      const members = t.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is BotDTO => Boolean(b));
      out.push({ key: t.id, kind: "chat", t, members });
    }
    const pinned = (e: Entry) => (e.kind === "dm" ? e.bot.pinned || e.bot.primary : e.t.pinned);
    return out.sort((a, b) => Number(pinned(b)) - Number(pinned(a)) || entryTime(b).localeCompare(entryTime(a)));
  }, [threads, bots, sleepingIds]);

  const isUnread = (t: ThreadDTO | null) => {
    if (!t || t.status !== "idle") return false;
    const base = new Date(seen[t.id] ?? bootAt).getTime();
    return new Date(t.lastActivityAt).getTime() - base > 1500;
  };

  const navTo = (href: string) => {
    router.push(href);
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
  };

  const botMenu = (b: BotDTO): MenuItem[] => [
    { label: "Privater Chat", icon: "chat", onClick: () => void nav.openDM(b) },
    { label: "Neuer Chat mit Bot", icon: "plus", onClick: () => setNewChat({ preset: [b.id] }) },
    { sep: true },
    { label: "Bearbeiten", icon: "edit", onClick: () => setBotDialog({ bot: b }) },
    ...(!b.primary
      ? [
          { label: b.pinned ? "Lospinnen" : "Anpinnen", icon: "pin" as const, onClick: () => void patch(`/bots/${b.id}`, { pinned: !b.pinned }).then(() => reloadProjects()) },
          { label: "Ausblenden", icon: "eye" as const, onClick: () => void patch(`/bots/${b.id}`, { hidden: true }).then(() => reloadProjects()) },
        ]
      : []),
  ];
  const hiddenBots = bots.filter((b) => b.hidden);

  const logout = async () => {
    await post("/auth/sign-out", {});
    location.href = "/login";
  };

  return (
    <aside className="side" aria-label="Navigation">
      <Resizer cssVar="--side-w" storageKey="bibu.w.side" defaultWidth={280} min={220} keepFree={720} edge="right" label="Breite der Navigation ändern" />
      <div className="side-in">
        <div className="brand">
          <div className="brand-lockup"><BrandMark size={24} /><span className="wordmark"><b>Bibu</b><i>Work</i></span></div>
          <button className="icon-btn" onClick={() => setSideOpen(false)} aria-label="Seitenleiste schließen" title="Seitenleiste schließen"><Icon name="sidebar" /></button>
        </div>
        {inSettings ? (
          <div className="side-scroll set-nav-side">
            <button className="nav-new" onClick={() => navTo("/")}><Icon name="chev" className="back-chev" />Zurück</button>
            {SETTINGS_NAV.map((g) => (
              <div key={g.name} className="set-nav-group">
                <div className="nav-head"><span>{g.name}</span></div>
                {g.items.map((i) => (
                  <button key={i.id} className={`nav-new${settingsId === i.id ? " on" : ""}`} onClick={() => navTo(`/settings/${i.id}`)} aria-current={settingsId === i.id ? "page" : undefined}><Icon name={i.icon} />{i.title}</button>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="side-tools">
              <button className="side-search" onClick={() => setSearchOpen(true)}>
                <Icon name="search" />
                <span>Suchen</span>
                <kbd>Strg K</kbd>
              </button>
              <Menu
                align="right"
                items={[
                  { label: "Neuer Chat", icon: "chat", sub: "Zu einem Thema, mit einem oder mehreren Bots", onClick: () => setNewChat({}) },
                  { label: "Neuer Bot", icon: "plus", sub: "Mit eigener Aufgabe und eigener VM", onClick: () => setBotDialog({ bot: null }) },
                ]}
                trigger={({ onClick, open }) => (
                  <button className={`side-new${open ? " on" : ""}`} onClick={onClick} aria-label="Neu" title="Neuer Chat oder Bot (Strg N)" aria-haspopup="menu" aria-expanded={open}>
                    <Icon name="write" />
                  </button>
                )}
              />
            </div>

            <div className="side-scroll chat-list">
              {entries.map((e) => {
                const t = e.t;
                const active = Boolean(t && t.id === activeId);
                const items = e.kind === "dm" ? botMenu(e.bot) : tm.itemsFor(e.t);
                return (
                  <Row
                    key={e.key}
                    e={e}
                    active={active}
                    unread={isUnread(t)}
                    busy={e.kind === "dm" ? busyBots.has(e.bot.id) : false}
                    items={items}
                    onOpen={e.kind === "dm" ? () => void nav.openDM(e.bot) : undefined}
                    onContext={(ev) => ctx.open(ev, items)}
                  />
                );
              })}
              {hiddenBots.length > 0 && (
                <Menu
                  align="left"
                  items={[{ heading: "Ausgeblendete Bots" }, ...hiddenBots.map<MenuItem>((b) => ({ label: b.name, sub: "Wieder anzeigen", onClick: () => void patch(`/bots/${b.id}`, { hidden: false }).then(() => reloadProjects()) }))]}
                  trigger={({ onClick }) => (
                    <button className="nav-new add-row" onClick={onClick}><Icon name="eye" />{hiddenBots.length} ausgeblendet</button>
                  )}
                />
              )}
            </div>

            <button className="nav-new more-toggle" id="moreBtn" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}><Icon name="more" />Mehr<Icon name="chev" className="more-chev" /></button>
            <div className={`nav-more${moreOpen ? " open" : ""}`} inert={!moreOpen}>
              <div>
                {([["/workflows", "flow", "Workflows"], ["/automations", "clock", "Automatisierungen"], ["/extensions", "plug", "Erweiterungen"], ["/monitor", "monitor", "Monitor"]] as const).map(([href, icon, label]) => (
                  <button key={href} className={`nav-new sub${pathname.startsWith(href) ? " on" : ""}`} onClick={() => navTo(href)}><Icon name={icon} />{label}</button>
                ))}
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
                            <span className="sub">{w.note && w.note !== DEFAULT_NOTE ? w.note : (bots.find((b) => b.id === t.projectId)?.name ?? "")}</span>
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
          </>
        )}
        <div className="side-foot">
          <Menu
            dir="up"
            align="left"
            className="account-pop"
            items={[
              { label: "Einstellungen", icon: "gear", onClick: () => navTo("/settings") },
              { label: "Nutzung", icon: "chart", onClick: () => navTo("/usage") },
              { label: "Memory", icon: "brain", onClick: () => navTo("/memory") },
              { label: "Monitor", icon: "monitor", onClick: () => navTo("/monitor") },
              ...(me?.user.role === "admin" ? [{ label: "Admin", icon: "shield" as const, onClick: () => navTo("/admin") }] : []),
              { sep: true },
              { label: "Abmelden", icon: "logout", danger: true, onClick: () => void logout() },
            ]}
            trigger={({ onClick, open }) => (
              <button className="account" onClick={onClick} aria-haspopup="menu" aria-expanded={open}>
                <span className="avatar">{initials(me?.user.name ?? "")}</span>
                <span className="account-text">
                  <span className="account-name">{me?.user.name ?? "…"}</span>
                  <span className="account-sub">{me?.user.email ?? ""}</span>
                </span>
              </button>
            )}
          />
          <button className={`icon-btn${pathname.startsWith("/settings") ? " on" : ""}`} onClick={() => navTo("/settings")} aria-label="Einstellungen" title="Einstellungen"><Icon name="gear" /></button>
        </div>
      </div>
      {tm.node}
      {ctx.node}
      <BotDialog open={Boolean(botDialog)} bot={botDialog?.bot ?? null} onClose={() => setBotDialog(null)} />
      <NewChatDialog open={Boolean(newChat)} preset={newChat?.preset} onClose={() => setNewChat(null)} />
      <ChatBotsDialog open={Boolean(botsFor)} thread={botsFor} onClose={() => setBotsFor(null)} />
    </aside>
  );
}
