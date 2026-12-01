"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { get, subscribe } from "@/lib/api";
import { applyBibu } from "@/lib/bibu";
import { compareThreads } from "@bibu/shared";
import type { BotDTO, JobDTO, Me, NotificationDTO, ProjectDTO, ThreadDTO, UserEvent } from "@/lib/types";

/** Bots in the order of the sidebar: the main Bot, pinned ones, then the rest. */
export function sortBots(list: BotDTO[]): BotDTO[] {
  return [...list].sort(
    (a, b) =>
      Number(b.primary) - Number(a.primary) ||
      Number(b.pinned) - Number(a.pinned) ||
      (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

type Toast = { id: number; text: string; action?: { label: string; fn: () => void } };

export type Prefs = { fs: "Klein" | "Normal" | "Groß"; autoOpen: boolean; sideMode: "projects" | "flat"; pTag: boolean; bibu: string; bibuMotion: boolean; theme: "system" | "light" | "dark" };
export type Wakeup = { id: string; threadId: string; at: string; note: string; createdBy: "user" | "agent" };

const defaultPrefs: Prefs = { fs: "Normal", autoOpen: false, sideMode: "projects", pTag: true, bibu: "ink", bibuMotion: true, theme: "system" };
const FS: Record<Prefs["fs"], string> = { Klein: "14px", Normal: "15px", Groß: "16.5px" };

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as T) } : fallback;
  } catch {
    return fallback;
  }
}

type Ctx = {
  me: Me | null;
  threads: ThreadDTO[];
  projects: ProjectDTO[];
  /** The same list as projects: every project is a Bot. Sorted for the sidebar. */
  bots: BotDTO[];
  botById: (id: string | null | undefined) => BotDTO | null;
  jobs: Record<string, JobDTO>;
  notifications: NotificationDTO[];
  reloadMe: () => Promise<void>;
  reloadThreads: () => Promise<void>;
  reloadProjects: () => Promise<void>;
  reloadNotifications: () => Promise<void>;
  toast: (text: string, action?: Toast["action"]) => void;
  dismissToast: (id: number) => void;
  toasts: Toast[];
  openSettings: (tab?: string) => void;
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
  sideOpen: boolean;
  setSideOpen: (v: boolean) => void;
  panel: ReactNode;
  setPanel: (n: ReactNode) => void;
  panelOpen: boolean;
  setPanelOpen: (v: boolean) => void;
  /** Seitenleiste rechts über die ganze Breite, zum Beispiel für Vorschauen. */
  panelMax: boolean;
  setPanelMax: (v: boolean) => void;
  onUserEvent: (fn: (e: UserEvent) => void) => () => void;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  wakeups: Wakeup[];
  reloadWakeups: () => Promise<void>;
  seen: Record<string, string>;
  markSeen: (threadId: string) => void;
};

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error("AppContext fehlt");
  return c;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [threads, setThreads] = useState<ThreadDTO[]>([]);
  const [projects, setProjects] = useState<ProjectDTO[]>([]);
  const [jobs, setJobs] = useState<Record<string, JobDTO>>({});
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(true);
  const [panel, setPanel] = useState<ReactNode>(null);
  const [panelOpen, setPanelOpenState] = useState(false);
  const [panelMax, setPanelMax] = useState(false);
  const setPanelOpen = useCallback((v: boolean) => {
    setPanelOpenState(v);
    if (!v) setPanelMax(false);
  }, []);
  const listeners = useRef(new Set<(e: UserEvent) => void>());
  const [prefs, setPrefsState] = useState<Prefs>(defaultPrefs);
  const [wakeups, setWakeups] = useState<Wakeup[]>([]);
  const [seen, setSeen] = useState<Record<string, string>>({});

  useEffect(() => {
    setPrefsState(readJson("bibu.prefs", defaultPrefs));
    setSeen(readJson<Record<string, string>>("bibu.seen", {}));
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--fs", FS[prefs.fs]);
  }, [prefs.fs]);

  useEffect(() => applyBibu(prefs.bibu, prefs.bibuMotion), [prefs.bibu, prefs.bibuMotion]);

  // Light, dark or system. The choice is also kept on its own key, so the page can set it before
  // the first paint (see THEME_SCRIPT in app/layout.tsx).
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === "system") delete root.dataset.theme;
    else root.dataset.theme = prefs.theme;
    try {
      if (prefs.theme === "system") localStorage.removeItem("bibu.theme");
      else localStorage.setItem("bibu.theme", prefs.theme);
    } catch {
      return;
    }
  }, [prefs.theme]);

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((cur) => {
      const next = { ...cur, ...p };
      try {
        localStorage.setItem("bibu.prefs", JSON.stringify(next));
      } catch {
        return next;
      }
      return next;
    });
  }, []);

  const markSeen = useCallback((threadId: string) => {
    setSeen((cur) => {
      const next = { ...cur, [threadId]: new Date().toISOString() };
      try {
        localStorage.setItem("bibu.seen", JSON.stringify(next));
      } catch {
        return next;
      }
      return next;
    });
  }, []);

  const reloadWakeups = useCallback(async () => setWakeups(await get<Wakeup[]>("/automations/wakeups")), []);
  const toastSeq = useRef(0);

  const reloadMe = useCallback(async () => setMe(await get<Me>("/me")), []);
  const reloadThreads = useCallback(async () => setThreads((await get<ThreadDTO[]>("/threads")).sort(compareThreads)), []);
  const reloadProjects = useCallback(async () => setProjects(await get<ProjectDTO[]>("/projects")), []);
  const reloadNotifications = useCallback(async () => setNotifications(await get<NotificationDTO[]>("/notifications")), []);

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((text: string, action?: Toast["action"]) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, text, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 6000 : 3200);
  }, []);

  useEffect(() => {
    void reloadMe();
    void reloadThreads();
    void reloadProjects();
    void reloadNotifications();
    void reloadWakeups();
    const wt = setInterval(() => void reloadWakeups(), 60_000);
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
    return () => clearInterval(wt);
  }, [reloadMe, reloadThreads, reloadProjects, reloadNotifications, reloadWakeups]);

  useEffect(() => {
    return subscribe<UserEvent>(
      "/events",
      (e) => {
        if (e.type === "thread.updated" && e.thread.status === "running") void reloadWakeups();
        if (e.type === "thread.updated") {
          setThreads((list) => {
            const rest = list.filter((t) => t.id !== e.thread.id);
            return [e.thread, ...rest].sort(compareThreads);
          });
        } else if (e.type === "thread.deleted") {
          setThreads((list) => list.filter((t) => t.id !== e.threadId));
        } else if (e.type === "job.updated") {
          setJobs((j) => ({ ...j, [e.job.threadId]: e.job }));
        } else if (e.type === "notification") {
          setNotifications((n) => [e.notification, ...n].slice(0, 50));
        } else if (e.type === "killswitch") {
          void reloadMe();
          void reloadThreads();
        } else if (e.type === "usage.updated") {
          void reloadMe();
        } else if (e.type === "projects.changed" || e.type === "bots.changed") {
          void reloadProjects();
        }
        for (const fn of listeners.current) fn(e);
      },
      () => {
        void reloadThreads();
      },
    );
  }, [reloadMe, reloadProjects, reloadThreads, reloadWakeups]);

  const onUserEvent = useCallback((fn: (e: UserEvent) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const bots = useMemo(() => sortBots(projects), [projects]);
  const botById = useCallback((id: string | null | undefined) => (id ? (projects.find((p) => p.id === id) ?? null) : null), [projects]);

  const value = useMemo<Ctx>(
    () => ({
      me,
      threads,
      projects,
      bots,
      botById,
      jobs,
      notifications,
      reloadMe,
      reloadThreads,
      reloadProjects,
      reloadNotifications,
      toast,
      dismissToast,
      toasts,
      openSettings: (tab?: string) => router.push(tab ? `/settings/${tab}` : "/settings"),
      searchOpen,
      setSearchOpen,
      sideOpen,
      setSideOpen,
      panel,
      setPanel,
      panelOpen,
      setPanelOpen,
      panelMax,
      setPanelMax,
      onUserEvent,
      prefs,
      setPrefs,
      wakeups,
      reloadWakeups,
      seen,
      markSeen,
    }),
    [me, threads, projects, bots, botById, jobs, notifications, reloadMe, reloadThreads, reloadProjects, reloadNotifications, toast, dismissToast, toasts, router, searchOpen, sideOpen, panel, panelOpen, setPanelOpen, panelMax, onUserEvent, prefs, setPrefs, wakeups, reloadWakeups, seen, markSeen],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
