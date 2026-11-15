"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { get, subscribe } from "@/lib/api";
import type { JobDTO, Me, NotificationDTO, ProjectDTO, ThreadDTO, UserEvent } from "@/lib/types";

type Toast = { id: number; text: string; action?: { label: string; fn: () => void } };

type Ctx = {
  me: Me | null;
  threads: ThreadDTO[];
  projects: ProjectDTO[];
  jobs: Record<string, JobDTO>;
  notifications: NotificationDTO[];
  reloadMe: () => Promise<void>;
  reloadThreads: () => Promise<void>;
  reloadProjects: () => Promise<void>;
  reloadNotifications: () => Promise<void>;
  toast: (text: string, action?: Toast["action"]) => void;
  toasts: Toast[];
  settingsOpen: string | null;
  openSettings: (tab?: string) => void;
  closeSettings: () => void;
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
  sideOpen: boolean;
  setSideOpen: (v: boolean) => void;
  panel: ReactNode;
  setPanel: (n: ReactNode) => void;
  panelOpen: boolean;
  setPanelOpen: (v: boolean) => void;
  onUserEvent: (fn: (e: UserEvent) => void) => () => void;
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
  const [settingsOpen, setSettingsOpen] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(true);
  const [panel, setPanel] = useState<ReactNode>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const listeners = useRef(new Set<(e: UserEvent) => void>());
  const toastSeq = useRef(0);

  const reloadMe = useCallback(async () => setMe(await get<Me>("/me")), []);
  const reloadThreads = useCallback(async () => setThreads(await get<ThreadDTO[]>("/threads")), []);
  const reloadProjects = useCallback(async () => setProjects(await get<ProjectDTO[]>("/projects")), []);
  const reloadNotifications = useCallback(async () => setNotifications(await get<NotificationDTO[]>("/notifications")), []);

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
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
  }, [reloadMe, reloadThreads, reloadProjects, reloadNotifications]);

  useEffect(() => {
    return subscribe<UserEvent>(
      "/events",
      (e) => {
        if (e.type === "thread.updated") {
          setThreads((list) => {
            const rest = list.filter((t) => t.id !== e.thread.id);
            return [e.thread, ...rest].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
          });
        } else if (e.type === "thread.deleted") {
          setThreads((list) => list.filter((t) => t.id !== e.threadId));
        } else if (e.type === "job.updated") {
          setJobs((j) => ({ ...j, [e.job.threadId]: e.job }));
        } else if (e.type === "notification") {
          setNotifications((n) => [e.notification, ...n].slice(0, 50));
        } else if (e.type === "usage.updated") {
          void reloadMe();
        } else if (e.type === "projects.changed") {
          void reloadProjects();
        }
        for (const fn of listeners.current) fn(e);
      },
      () => {
        void reloadThreads();
      },
    );
  }, [reloadMe, reloadProjects, reloadThreads]);

  const onUserEvent = useCallback((fn: (e: UserEvent) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      me,
      threads,
      projects,
      jobs,
      notifications,
      reloadMe,
      reloadThreads,
      reloadProjects,
      reloadNotifications,
      toast,
      toasts,
      settingsOpen,
      openSettings: (tab?: string) => setSettingsOpen(tab ?? "model"),
      closeSettings: () => setSettingsOpen(null),
      searchOpen,
      setSearchOpen,
      sideOpen,
      setSideOpen,
      panel,
      setPanel,
      panelOpen,
      setPanelOpen,
      onUserEvent,
    }),
    [me, threads, projects, jobs, notifications, reloadMe, reloadThreads, reloadProjects, reloadNotifications, toast, toasts, settingsOpen, searchOpen, sideOpen, panel, panelOpen, onUserEvent],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
