"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { BrandMark } from "./BrandMark";
import { BotAvatar, BotStack } from "./BotAvatar";
import { patch, post, put } from "@/lib/api";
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

type Tab = "bots" | "threads";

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

type DragProps = {
  dragging: boolean;
  mark: "before" | "after" | null;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
};

type Group = "pinned" | "free";
type DropTarget = { group: Group; id: string | null; after: boolean };

/** Status icon of a chat: working, waiting, error, just finished, unread. */
function useStatusIcon(status: ThreadDTO["status"], unread: boolean, active: boolean, pinned: boolean) {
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
  const working = status === "running";
  const paused = status === "paused" || status === "waiting";
  const icon = working ? (
    <span className="spin" />
  ) : paused ? (
    <i className="qdot" />
  ) : status === "error" ? (
    <Icon name="alert" className="err-ic" />
  ) : settle ? (
    <Icon name="check" />
  ) : unread && !active ? (
    <i className="udot" />
  ) : pinned ? (
    <Icon name="pin" className="pin-ic" />
  ) : null;
  return { icon, working, paused, settle };
}

type ChatRowProps = { t: ThreadDTO; bots: BotDTO[]; active: boolean; unread: boolean; items: MenuItem[]; onContext: (e: React.MouseEvent) => void; drag?: DragProps; quickLeft?: string };

function ChatRow({ t, bots, active, unread, items, onContext, drag, quickLeft }: ChatRowProps) {
  const { icon, working, paused, settle } = useStatusIcon(t.status, unread, active, t.pinned);
  const members = t.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is BotDTO => Boolean(b));
  const starter = t.createdByBot ? bots.find((b) => b.id === t.createdByBot) : null;
  const isThread = t.kind === "thread";
  const sub = t.topic.trim() || (starter ? `von ${starter.name}` : members.map((m) => m.name).join(", "));
  return (
    <div
      className={`chat-row${active ? " active" : ""}${working ? " working" : ""}${paused ? " waiting" : ""}${unread && !active ? " unread" : ""}${settle ? " settle" : ""}${drag?.dragging ? " dragging" : ""}${drag?.mark ? ` drop-${drag.mark}` : ""}`}
      draggable={Boolean(drag)}
      onContextMenu={onContext}
      onDragStart={drag?.onDragStart}
      onDragOver={drag?.onDragOver}
      onDrop={drag?.onDrop}
      onDragEnd={drag?.onDragEnd}>
      <Link className={`chat with-av${isThread ? " thread-row" : ""}`} href={`/t/${t.id}`}>
        {isThread ? (
          <span className="topic-mark" aria-hidden="true">
            #
            <span className="topic-av">{members.length > 1 ? <BotStack bots={members} size={13} max={3} /> : <BotAvatar bot={members[0]} size={14} />}</span>
          </span>
        ) : (
          <span className="row-av"><BotAvatar bot={members[0]} size={18} /></span>
        )}
        {isThread ? (
          <span className="item-col">
            <span className="item-text">{t.title}</span>
            <span className="sub">{sub}</span>
          </span>
        ) : (
          <span className="item-text">{t.title}</span>
        )}
        {icon && <span className="st on">{icon}</span>}
      </Link>
      <span className="when">{t.status === "waiting" ? "Freigabe" : paused ? "Pausiert" : working ? "" : (quickLeft ?? relTime(t.lastActivityAt))}</span>
      <div className="row-btns">
        <Menu align="right" items={items} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr" title="Mehr"><Icon name="more" /></button>} />
      </div>
    </div>
  );
}

type BotRowProps = { bot: BotDTO; dm: ThreadDTO | null; busy: boolean; active: boolean; unread: boolean; items: MenuItem[]; onOpen: () => void; onContext: (e: React.MouseEvent) => void };

function BotRow({ bot, dm, busy, active, unread, items, onOpen, onContext }: BotRowProps) {
  const status = busy && dm?.status !== "running" ? "running" : (dm?.status ?? "idle");
  const { icon, working, paused } = useStatusIcon(status, unread, active, false);
  return (
    <div className={`chat-row bot-row${active ? " active" : ""}${working ? " working" : ""}${paused ? " waiting" : ""}${unread && !active ? " unread" : ""}`} onContextMenu={onContext}>
      <button className="chat with-av" onClick={onOpen}>
        <span className="row-av big">
          <BotAvatar bot={bot} size={26} />
        </span>
        <span className="item-col">
          <span className="item-text">{bot.name}</span>
          <span className="sub">{working ? "arbeitet …" : paused ? "wartet auf dich" : bot.label || (bot.primary ? "Haupt-Bot" : "Bot")}</span>
        </span>
        {icon && <span className="st on">{icon}</span>}
      </button>
      <span className="when">{dm && !working && !paused ? relTime(dm.lastActivityAt) : ""}</span>
      <div className="row-btns">
        <Menu align="right" items={items} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr" title="Mehr"><Icon name="more" /></button>} />
      </div>
    </div>
  );
}

export function Sidebar() {
  const { me, threads, bots, jobs, setSideOpen, setSearchOpen, reloadProjects, toast, wakeups, seen } = useApp();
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
  const activeThread = threads.find((t) => t.id === activeId);
  const quickBot = pathname.startsWith("/q/") ? pathname.slice(3) : null;

  const [tab, setTabState] = useState<Tab>("bots");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("bibu.sideTab");
      if (saved === "bots" || saved === "threads") setTabState(saved);
    } catch {
      return;
    }
  }, []);
  const setTab = (t: Tab) => {
    setTabState(t);
    try {
      localStorage.setItem("bibu.sideTab", t);
    } catch {
      return;
    }
  };
  // Follow the open chat: a private chat lives under Bots, everything else under Threads.
  useEffect(() => {
    if (activeThread) setTabState(activeThread.kind === "dm" ? "bots" : "threads");
  }, [activeThread?.id, activeThread?.kind]);

  const sleepingIds = useMemo(() => new Set(wakeups.map((w) => w.threadId)), [wakeups]);
  const visible = useMemo(() => threads.filter((t) => !t.parentThreadId), [threads]);
  const awake = useMemo(() => visible.filter((t) => !sleepingIds.has(t.id) || t.status === "running" || t.status === "paused" || t.status === "waiting"), [visible, sleepingIds]);
  const sleeping = useMemo(() => {
    const out: Array<{ w: Wakeup; t: ThreadDTO }> = [];
    for (const w of wakeups) {
      const t = threads.find((x) => x.id === w.threadId);
      if (t && t.status !== "running" && t.status !== "paused" && t.status !== "waiting" && !out.some((o) => o.t.id === t.id)) out.push({ w, t });
    }
    return out;
  }, [wakeups, threads]);
  const chats = useMemo(() => awake.filter((t) => t.kind === "thread"), [awake]);
  const pinned = useMemo(() => chats.filter((t) => t.pinned), [chats]);
  const free = useMemo(() => chats.filter((t) => !t.pinned), [chats]);
  const quick = useMemo(() => awake.filter((t) => t.kind === "quick"), [awake]);
  const dmOf = useMemo(() => {
    const m = new Map<string, ThreadDTO>();
    for (const t of threads) if (t.kind === "dm" && t.projectId && !m.has(t.projectId)) m.set(t.projectId, t);
    return m;
  }, [threads]);
  /** A Bot is busy when one of its jobs runs anywhere. */
  const busyBots = useMemo(() => {
    const s = new Set<string>();
    for (const t of threads) {
      if (t.status !== "running") continue;
      const j = jobs[t.id];
      const id = j?.botId ?? t.projectId;
      if (id) s.add(id);
    }
    return s;
  }, [threads, jobs]);
  const shownBots = bots.filter((b) => !b.hidden);
  const hiddenBots = bots.filter((b) => b.hidden);

  const isUnread = (t: ThreadDTO) => {
    if (t.status !== "idle") return false;
    const base = new Date(seen[t.id] ?? bootAt).getTime();
    return new Date(t.lastActivityAt).getTime() - base > 1500;
  };
  const unreadChats = chats.concat(quick).some((t) => isUnread(t) && t.id !== activeId);
  const unreadBots = [...dmOf.values()].some((t) => isUnread(t) && t.id !== activeId);

  const navTo = (href: string) => {
    router.push(href);
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
  };

  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const groupList = (g: Group): ThreadDTO[] => (g === "pinned" ? pinned : free);

  const applyDrop = async (id: string, target: DropTarget) => {
    const moving = threads.find((t) => t.id === id);
    if (!moving) return;
    const list = groupList(target.group).filter((t) => t.id !== id);
    const at = target.id === null ? list.length : Math.max(0, list.findIndex((t) => t.id === target.id) + (target.after ? 1 : 0));
    const ordered = [...list.slice(0, at), moving, ...list.slice(at)].map((t) => t.id);
    try {
      if (target.group === "pinned" && !moving.pinned) await patch(`/threads/${id}`, { pinned: true });
      else if (target.group === "free" && moving.pinned) await patch(`/threads/${id}`, { pinned: false });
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

  const chatRow = (t: ThreadDTO, group?: Group) => (
    <ChatRow
      key={t.id}
      t={t}
      bots={bots}
      active={t.id === activeId}
      unread={isUnread(t)}
      items={tm.itemsFor(t)}
      onContext={(e) => ctx.open(e, tm.itemsFor(t))}
      drag={group ? dragFor(t, group) : undefined}
      quickLeft={t.kind === "quick" ? fmtLeft(new Date(t.lastActivityAt).getTime() + 7 * 86400_000 - now) : undefined}
    />
  );

  const botMenu = (b: BotDTO): MenuItem[] => [
    { label: "Privater Chat", icon: "chat", onClick: () => void nav.openDM(b) },
    { label: "Schnellchat", icon: "sparkles", onClick: () => nav.quickChat(b) },
    { label: "Neuer Thread mit Bot", icon: "plus", onClick: () => setNewChat({ preset: [b.id] }) },
    { sep: true },
    { label: "Bearbeiten", icon: "edit", onClick: () => setBotDialog({ bot: b }) },
    ...(!b.primary
      ? [
          { label: b.pinned ? "Lospinnen" : "Anpinnen", icon: "pin" as const, onClick: () => void patch(`/bots/${b.id}`, { pinned: !b.pinned }).then(() => reloadProjects()) },
          { label: b.hidden ? "Wieder anzeigen" : "Ausblenden", icon: "eye" as const, onClick: () => void patch(`/bots/${b.id}`, { hidden: !b.hidden }).then(() => reloadProjects()) },
        ]
      : []),
  ];

  const quickItems: MenuItem[] = [
    { heading: "Schnellchat mit" },
    ...shownBots.map<MenuItem>((b) => ({ label: b.name, sub: b.primary ? "Haupt-Bot" : b.label || undefined, onClick: () => nav.quickChat(b) })),
  ];

  const logout = async () => {
    await post("/auth/sign-out", {});
    location.href = "/login";
  };

  return (
    <aside className="side" aria-label="Navigation">
      <Resizer cssVar="--side-w" storageKey="bibu.w.side" defaultWidth={260} min={210} keepFree={720} edge="right" label="Breite der Navigation ändern" />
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
            <div className="side-actions">
              <Menu
                align="left"
                items={quickItems}
                trigger={({ onClick, open }) => (
                  <button className={`quick-btn${quickBot ? " on" : ""}${open ? " open" : ""}`} onClick={onClick} aria-haspopup="menu" aria-expanded={open} title="Kurze Frage an einen Bot (Strg J)">
                    <Icon name="sparkles" />
                    <span>Schnellchat</span>
                    <kbd>Strg J</kbd>
                  </button>
                )}
              />
              <button className="icon-btn" onClick={() => setSearchOpen(true)} aria-label="Suchen" title="Suchen (Strg K)"><Icon name="search" /></button>
              <button className="icon-btn" onClick={() => setNewChat({})} aria-label="Neuer Thread" title="Neuer Thread (Strg N)"><Icon name="write" /></button>
            </div>

            <div className="side-tabs" role="tablist" aria-label="Ansicht">
              <button role="tab" aria-selected={tab === "bots"} className={tab === "bots" ? "on" : ""} onClick={() => setTab("bots")}>
                Bots{unreadBots && tab !== "bots" && <i className="tab-dot" />}
              </button>
              <button role="tab" aria-selected={tab === "threads"} className={tab === "threads" ? "on" : ""} onClick={() => setTab("threads")}>
                Threads{unreadChats && tab !== "threads" && <i className="tab-dot" />}
              </button>
            </div>

            <div className="side-scroll">
              {tab === "bots" ? (
                <>
                  <div className="flat-list bot-list">
                    {shownBots.map((b) => {
                      const dm = dmOf.get(b.id) ?? null;
                      return (
                        <BotRow
                          key={b.id}
                          bot={b}
                          dm={dm}
                          busy={busyBots.has(b.id)}
                          active={Boolean(dm && dm.id === activeId)}
                          unread={Boolean(dm && isUnread(dm))}
                          items={botMenu(b)}
                          onOpen={() => void nav.openDM(b)}
                          onContext={(e) => ctx.open(e, botMenu(b))}
                        />
                      );
                    })}
                  </div>
                  <button className="nav-new add-row" onClick={() => setBotDialog({ bot: null })}><Icon name="plus" />Neuer Bot</button>
                  {hiddenBots.length > 0 && (
                    <>
                      <div className="nav-head"><span>Ausgeblendet</span></div>
                      <div className="flat-list bot-list dim">
                        {hiddenBots.map((b) => (
                          <BotRow key={b.id} bot={b} dm={dmOf.get(b.id) ?? null} busy={busyBots.has(b.id)} active={dmOf.get(b.id)?.id === activeId} unread={false} items={botMenu(b)} onOpen={() => void nav.openDM(b)} onContext={(e) => ctx.open(e, botMenu(b))} />
                        ))}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  <button className="nav-new add-row" onClick={() => setNewChat({})}><Icon name="plus" />Neuer Thread</button>
                  {pinned.length > 0 && (
                    <>
                      <div className="nav-head"><span>Angepinnt</span></div>
                      <div className={`flat-list sb-drop${drop?.group === "pinned" && drop.id === null ? " over" : ""}`} {...zone("pinned")}>{pinned.map((t) => chatRow(t, "pinned"))}</div>
                    </>
                  )}
                  <div className="nav-head"><span>Threads</span></div>
                  <div className={`flat-list sb-drop${drop?.group === "free" && drop.id === null ? " over" : ""}`} {...zone("free")}>
                    {free.map((t) => chatRow(t, "free"))}
                    {free.length === 0 && <div className="side-empty">Noch keine Threads. Ein Thread ist eine Unterhaltung zu einem Thema, mit einem oder mehreren Bots. Du oder ein Bot können einen anlegen.</div>}
                  </div>
                  {quick.length > 0 && (
                    <>
                      <div className="nav-head" title="Schnellchats verschwinden nach 7 Tagen, außer du behältst sie."><span>Schnellchats</span></div>
                      <div className="flat-list">{quick.map((t) => chatRow(t))}</div>
                    </>
                  )}
                </>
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
