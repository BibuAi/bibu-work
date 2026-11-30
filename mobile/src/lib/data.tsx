import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, subscribe } from './api';
import { useAuth } from './auth';
import {
  compareThreads,
  type ApprovalDTO,
  type ModelOptions,
  type NotificationDTO,
  type ProjectDTO,
  type ThreadDTO,
  type UserEvent,
} from './types';

type DataState = {
  threads: ThreadDTO[];
  projects: ProjectDTO[];
  notifications: NotificationDTO[];
  unread: number;
  approvals: ApprovalDTO[];
  models: ModelOptions | null;
  loading: boolean;
  reload: () => Promise<void>;
  upsertThread: (t: ThreadDTO) => void;
  removeThread: (id: string) => void;
  markRead: () => Promise<void>;
};

const DataContext = createContext<DataState | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const { refreshMe, expired } = useAuth();
  const [threads, setThreads] = useState<ThreadDTO[]>([]);
  const [projects, setProjects] = useState<ProjectDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [approvals, setApprovals] = useState<ApprovalDTO[]>([]);
  const [models, setModels] = useState<ModelOptions | null>(null);
  const [loading, setLoading] = useState(true);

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
              loadProjects().catch(() => {});
              break;
            case 'killswitch':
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

  const unread = notifications.filter((n) => !n.readAt).length;

  const value = useMemo(
    () => ({
      threads,
      projects,
      notifications,
      unread,
      approvals,
      models,
      loading,
      reload,
      upsertThread,
      removeThread,
      markRead,
    }),
    [threads, projects, notifications, unread, approvals, models, loading, reload, upsertThread, removeThread, markRead],
  );
  return <DataContext value={value}>{children}</DataContext>;
}

export function useData() {
  const ctx = use(DataContext);
  if (!ctx) throw new Error('DataProvider fehlt');
  return ctx;
}
