import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';

import type { JobActivityProps } from '@/widgets/job-activity';
import { api, ensureCredentials } from './api';
import type { JobDTO, ThreadDetail } from './types';

// One Live Activity per chat while its job runs: Lock Screen + Dynamic Island with a timer
// that iOS ticks by itself. The app updates it from the live events while it runs and from
// the background refresh otherwise. Without push (free Apple ID) nothing can wake the app on
// demand, so the activity is marked stale if no update came for a while.

const STORE = 'bibu.activities';
const STALE_MS = 20 * 60 * 1000;
const ACTIVE = new Set<JobDTO['status']>(['queued', 'running', 'paused', 'waiting']);

type Entry = { activityId: string; jobId: string; title: string };

let factory: LiveActivityFactory<JobActivityProps> | null | undefined;
let entries: Record<string, Entry> | null = null; // by thread id
const live = new Map<string, LiveActivity<JobActivityProps>>(); // by activity id
const lastSent = new Map<string, { at: number; key: string; timer?: ReturnType<typeof setTimeout> }>();

function getFactory() {
  if (factory !== undefined) return factory;
  factory = null;
  // Not in Expo Go and not on Android: the widget extension only exists in the real build.
  if (Platform.OS !== 'ios' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return factory;
  try {
    factory = require('@/widgets/job-activity').default as LiveActivityFactory<JobActivityProps>;
  } catch {
    factory = null;
  }
  return factory;
}

export function liveActivitiesSupported() {
  return getFactory() !== null;
}

async function load() {
  if (entries) return entries;
  try {
    const raw = await SecureStore.getItemAsync(STORE, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    entries = raw ? JSON.parse(raw) : {};
  } catch {
    entries = {};
  }
  // Pick up activities that survived an app restart, drop the ones iOS already removed.
  const f = getFactory();
  if (f) {
    for (const a of f.getInstances()) live.set(a.getId(), a);
    for (const [threadId, e] of Object.entries(entries!)) if (!live.has(e.activityId)) delete entries![threadId];
  }
  return entries!;
}

function save() {
  SecureStore.setItemAsync(STORE, JSON.stringify(entries ?? {}), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  }).catch(() => {});
}

function duration(job: JobDTO) {
  const from = Date.parse(job.startedAt ?? job.createdAt);
  const to = job.finishedAt ? Date.parse(job.finishedAt) : Date.now();
  const s = Math.max(0, Math.round((to - from) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

function propsFor(job: JobDTO, title: string): JobActivityProps {
  const status: JobActivityProps['status'] =
    job.status === 'queued' ? 'running' : job.status === 'done' ? 'done' : job.status === 'failed' ? 'failed' : job.status === 'cancelled' ? 'cancelled' : job.status;
  return {
    title: title || job.title || 'BibuWork',
    step: job.status === 'queued' ? 'Startet …' : job.maxSteps > 0 ? `Schritt ${job.step} von ${job.maxSteps}` : `Schritt ${job.step}`,
    status,
    startedAt: Date.parse(job.startedAt ?? job.createdAt),
    duration: duration(job),
    progress: job.maxSteps > 0 ? Math.min(1, job.step / job.maxSteps) : -1,
  };
}

/** Starts, updates or ends the Live Activity of a chat for this job state. */
export async function syncJob(job: JobDTO, threadTitle: string) {
  const f = getFactory();
  if (!f) return;
  const all = await load();
  const entry = all[job.threadId];
  const props = propsFor(job, threadTitle);
  const active = ACTIVE.has(job.status);

  try {
    if (!entry) {
      if (!active) return;
      // Only for jobs that are really running now, not for old ones found on reload.
      if (Date.now() - Date.parse(job.startedAt ?? job.createdAt) > 6 * 3600 * 1000) return;
      const a = f.start(props, `bibuwork://?thread=${job.threadId}`, new Date(Date.now() + STALE_MS));
      live.set(a.getId(), a);
      all[job.threadId] = { activityId: a.getId(), jobId: job.id, title: props.title };
      save();
      return;
    }
    const a = live.get(entry.activityId);
    if (!a) {
      delete all[job.threadId];
      save();
      return syncJob(job, threadTitle);
    }
    if (!active) {
      if (entry.jobId !== job.id) return; // an older job finishing late
      clearTimeout(lastSent.get(job.threadId)?.timer);
      lastSent.delete(job.threadId);
      delete all[job.threadId];
      live.delete(entry.activityId);
      save();
      await a.end({ after: new Date(Date.now() + 30 * 60 * 1000) }, props, new Date());
      return;
    }
    if (entry.jobId !== job.id) {
      entry.jobId = job.id;
      save();
    }
    throttledUpdate(job.threadId, a, props);
  } catch {
    // Live Activities switched off in Settings, or iOS refused: nothing to show.
  }
}

// Many job events arrive per step; send at most one update every 2 s per chat, always the latest.
function throttledUpdate(threadId: string, a: LiveActivity<JobActivityProps>, props: JobActivityProps) {
  const key = `${props.status}|${props.step}|${props.title}`;
  const prev = lastSent.get(threadId);
  if (prev?.key === key && Date.now() - prev.at < 5 * 60 * 1000) return;
  const send = () => {
    lastSent.set(threadId, { at: Date.now(), key });
    a.update(props, new Date(Date.now() + STALE_MS)).catch(() => {});
  };
  clearTimeout(prev?.timer);
  const wait = prev ? 2000 - (Date.now() - prev.at) : 0;
  if (wait <= 0) send();
  else lastSent.set(threadId, { ...prev!, timer: setTimeout(send, wait) });
}

/** Ends the activity of a deleted chat right away. */
export async function endForThread(threadId: string) {
  if (!getFactory()) return;
  const all = await load();
  const e = all[threadId];
  if (!e) return;
  delete all[threadId];
  save();
  await live.get(e.activityId)?.end('immediate').catch(() => {});
  live.delete(e.activityId);
}

/**
 * Asks the server for the state of every chat that has an activity and updates it. Used when
 * the app comes back to the foreground and by the background refresh.
 */
export async function refreshActivities() {
  if (!getFactory()) return false;
  const all = await load();
  const ids = Object.keys(all);
  if (!ids.length) return false;
  if (!(await ensureCredentials())) return false;
  await Promise.all(
    ids.map(async (threadId) => {
      try {
        const d = await api<ThreadDetail>(`/threads/${threadId}`);
        if (d.job) await syncJob(d.job, d.thread.title);
        else await endForThread(threadId);
      } catch {
        // offline: leave it, iOS shows it as stale after a while
      }
    }),
  );
  return true;
}

export async function hasActivities() {
  if (!getFactory()) return false;
  return Object.keys(await load()).length > 0;
}
