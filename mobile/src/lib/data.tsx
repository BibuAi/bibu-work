import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import * as SecureStore from 'expo-secure-store';

import { api, ApiError, subscribe } from './api';
import { useAuth } from './auth';
import { scheduleBackgroundRefresh } from './background';
import { endForThread, liveActivitiesSupported, refreshActivities, syncJob } from './live-activity';
import {
  compareThreads,
  type ApprovalDTO,
  type JobDTO,
  type ModelOptions,
  type NotificationDTO,
  type BotDTO,
  type ProjectDTO,
  type ThreadDetail,
  type ThreadDTO,
  type UserEvent,
} from './types';

type DataState = {
  threads: ThreadDTO[];
  projects: ProjectDTO[];
  /** The same as projects (every project is a Bot), in sidebar order: main Bot, pinned, rest. */
  bots: BotDTO[];
  botById: (id: string | null | undefined) => BotDTO | null;
  notifications: NotificationDTO[];
  unread: number;
  approvals: ApprovalDTO[];
  models: ModelOptions | null;
  loading: boolean;
  /** Increments on every job or kill switch change, so pages like workflow runs can reload. */
  jobTick: number;
  reload: () => Promise<void>;
  upsertThread: (t: ThreadDTO) => void;
  removeThread: (id: string) => void;
  markRead: () => Promise<void>;
  /** Checks off one notification. */
  markOneRead: (id: string) => Promise<void>;
};

const DataContext = createContext<DataState | null>(null);

const LOCAL_READ_KEY = 'bibu.readNotifications';

/** Starts Live Activities for chats that are already working when the app opens. */
function syncRunning(threads: ThreadDTO[]) {
  if (!liveActivitiesSupported()) return;
  const busy = threads.filter((t) => t.status === 'running' || t.status === 'waiting' || t.status === 'paused').slice(0, 4);
  for (const t of busy)
    api<ThreadDetail>(`/threads/${t.id}`)
      .then((d) => d.job && syncJob(d.job, d.thread.title))
      .catch(() => {});
  if (busy.length) scheduleBackgroundRefresh();
  refreshActivities().catch(() => {});
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { refreshMe, expired } = useAuth();
  const [threads, setThreads] = useState<ThreadDTO[]>([]);
  const [projects, setProjects] = useState<ProjectDTO[]>([]);
  const [notifications, setNotificationsRaw] = useState<NotificationDTO[]>([]);
  // Notifications checked off on this phone while the server had no per-item endpoint yet.
  const [localRead, setLocalRead] = useState<Record<string, string>>({});
  useEffect(() => {
    SecureStore.getItemAsync(LOCAL_READ_KEY)
      .then((v) => v && setLocalRead(JSON.parse(v)))
      .catch(() => {});
  }, []);
  const setNotifications = setNotificationsRaw;
  const [approvals, setApprovals] = useState<ApprovalDTO[]>([]);
  const [models, setModels] = useState<ModelOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [jobTick, setJobTick] = useState(0);
  const titles = useRef(new Map<string, string>());
  useEffect(() => {
    titles.current = new Map(threads.map((t) => [t.id, t.title]));
  }, [threads]);

  // Bring the Live Activities up to date when the app comes back (events were missed meanwhile).
  useEffect(() => {
    if (!liveActivitiesSupported()) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refreshActivities().catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const loadProjects = useCallback(async () => {
    setProjects(await api<ProjectDTO[]>('/projects'));
  }, []);

  const reload = useCallback(async () => {
    try {
      const [t, p, n] = await Promise.all([
        api<ThreadDTO[]>('/threads'),
        api<ProjectDTO[]>('/projects'),
        api<NotificationDTO[]>('/notifications').catch(() => []),
      ]);
      setThreads(t.sort(compareThreads));
      setProjects(p);
      setNotifications(n);
      const waiting = t.filter((x) => x.status === 'waiting');
      const pending = await Promise.all(
        waiting.map((x) => api<ApprovalDTO[]>(`/threads/${x.id}/approvals`).catch(() => [])),
      );
      setApprovals(pending.flat().filter((a) => a.status === 'pending'));
      syncRunning(t);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload().catch(() => {});
  }, [reload]);

  useEffect(() => {
    api<ModelOptions>('/model-options')
      .then(setModels)
      .catch(() => {});
  }, []);

  useEffect(
    () =>
      subscribe<UserEvent>(
        '/events',
        (e) => {
          switch (e.type) {
            case 'thread.updated': {
              const t = (e as { thread: ThreadDTO }).thread;
              setThreads((prev) => [...prev.filter((x) => x.id !== t.id), t].sort(compareThreads));
              break;
            }
            case 'thread.deleted': {
              const id = (e as { threadId: string }).threadId;
              setThreads((prev) => prev.filter((x) => x.id !== id));
              setApprovals((prev) => prev.filter((a) => a.threadId !== id));
              endForThread(id).catch(() => {});
              break;
            }
            case 'notification': {
              const n = (e as { notification: NotificationDTO }).notification;
              setNotifications((prev) => [n, ...prev.filter((x) => x.id !== n.id)].slice(0, 50));
              break;
            }
            case 'approval': {
              const a = (e as { approval: ApprovalDTO }).approval;
              setApprovals((prev) => {
                const rest = prev.filter((x) => x.id !== a.id);
                return a.status === 'pending' ? [a, ...rest] : rest;
              });
              break;
            }
            case 'projects.changed':
            case 'bots.changed':
              loadProjects().catch(() => {});
              break;
            case 'job.updated': {
              setJobTick((n) => n + 1);
              const job = (e as { job: JobDTO }).job;
              syncJob(job, titles.current.get(job.threadId) ?? job.title).catch(() => {});
              if (job.status === 'running' || job.status === 'queued') scheduleBackgroundRefresh();
              break;
            }
            case 'killswitch':
              setJobTick((n) => n + 1);
              refreshMe();
              break;
            case 'usage.updated':
              refreshMe();
              break;
          }
        },
        () => {
          reload().catch(() => {});
        },
        expired,
      ),
    [reload, loadProjects, refreshMe, expired],
  );

  const upsertThread = useCallback((t: ThreadDTO) => {
    setThreads((prev) => [...prev.filter((x) => x.id !== t.id), t].sort(compareThreads));
  }, []);

  const removeThread = useCallback((id: string) => {
    setThreads((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const markRead = useCallback(async () => {
    await api('/notifications/read', { body: {} }).catch(() => {});
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: now })));
  }, []);

  const markOneRead = useCallback(async (id: string) => {
    const now = new Date().toISOString();
    setNotificationsRaw((prev) => prev.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: now } : n)));
    try {
      await api(`/notifications/${id}/read`, { body: {} });
    } catch (e) {
      // Older server without the endpoint: remember it on the phone instead.
      if (e instanceof ApiError && e.status === 404)
        setLocalRead((prev) => {
          const next = Object.fromEntries(Object.entries({ ...prev, [id]: now }).slice(-200));
          SecureStore.setItemAsync(LOCAL_READ_KEY, JSON.stringify(next)).catch(() => {});
          return next;
        });
    }
  }, []);

  const shown = notifications.map((n) => (n.readAt || !localRead[n.id] ? n : { ...n, readAt: localRead[n.id] }));
  const unread = shown.filter((n) => !n.readAt).length;

  const bots = useMemo(
    () =>
      [...projects].sort(
        (a, b) =>
          Number(b.primary) - Number(a.primary) ||
          Number(b.pinned) - Number(a.pinned) ||
          (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) ||
          a.createdAt.localeCompare(b.createdAt),
      ),
    [projects],
  );
  const botById = useCallback((id: string | null | undefined) => (id ? (projects.find((p) => p.id === id) ?? null) : null), [projects]);

  const value = useMemo(
    () => ({
      threads,
      projects,
      bots,
      botById,
      notifications: shown,
      unread,
      approvals,
      models,
      loading,
      jobTick,
      reload,
      upsertThread,
      removeThread,
      markRead,
      markOneRead,
    }),
    [threads, projects, bots, botById, shown, unread, approvals, models, loading, jobTick, reload, upsertThread, removeThread, markRead, markOneRead],
  );
  return <DataContext value={value}>{children}</DataContext>;
}

export function useData() {
  const ctx = use(DataContext);
  if (!ctx) throw new Error('DataProvider fehlt');
  return ctx;
}
