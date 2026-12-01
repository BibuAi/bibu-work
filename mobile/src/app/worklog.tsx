import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BibuLogo } from '@/components/bibu-logo';
import { ShimmerText } from '@/components/thread/glyph';
import { reduceThread } from '@/components/thread/thread-screen';
import { StepRow, ThoughtRow, workStatus } from '@/components/thread/timeline';
import { Markdown } from '@/components/markdown';
import { api, subscribe } from '@/lib/api';
import { useData } from '@/lib/data';
import { fmtDuration } from '@/lib/format';
import { C } from '@/lib/theme';
import { buildPieces, type Seg } from '@/lib/timeline';
import type { ThreadDetail, ThreadEvent } from '@/lib/types';

// The work of the newest job in a chat, in full: every thought and every tool call, live while
// the Bot works. Opened by tapping the status above the chat bar.
export default function WorkLog() {
  const { thread: threadId, job: jobParam } = useLocalSearchParams<{ thread: string; job?: string }>();
  const { bots } = useData();
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!threadId) return;
    api<ThreadDetail>(`/threads/${threadId}`)
      .then(setDetail)
      .catch(() => {});
    return subscribe<ThreadEvent>(`/threads/${threadId}/events`, (e) => setDetail((d) => reduceThread(d, e)));
  }, [threadId]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // A given answer (from its menu), else the newest job (from the status above the chat bar).
  const latest = detail?.job ?? null;
  const jobId = jobParam ?? latest?.id ?? null;
  const ms = jobId ? (detail?.messages ?? []).filter((m) => m.jobId === jobId) : [];
  const job = latest && latest.id === jobId ? latest : null;
  const segs = buildPieces(ms).filter((p): p is Seg => p.kind === 'seg');
  const work = segs.flatMap((sg) => sg.work);
  const answer = segs
    .flatMap((sg) => sg.body)
    .map((b) => (b.kind === 'text' ? b.text : ''))
    .filter(Boolean)
    .join('\n\n');
  const active = !!job && ['queued', 'running', 'paused', 'waiting'].includes(job.status);
  const bot = bots.find((b) => b.id === (job?.botId ?? detail?.thread.projectId)) ?? null;
  const startIso = job?.startedAt ?? ms[0]?.createdAt ?? null;
  const endIso = job?.finishedAt ?? (job && active ? null : (ms[ms.length - 1]?.createdAt ?? null));
  const started = startIso ? new Date(startIso).getTime() : null;
  const ended = endIso ? new Date(endIso).getTime() : null;
  const steps = work.filter((w) => w.kind === 'step').length;

  return (
    <>
      <Stack.Screen options={{ title: 'Arbeitsprotokoll' }} />
      {!detail ? (
        <View style={s.center}>
          <ActivityIndicator />
        </View>
      ) : (
        <ScrollView style={s.root} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={s.content}>
          <View style={s.head}>
            <BibuLogo size={44} color={bot?.color} eyes={bot?.eyes} shape={bot?.shape} accessory={bot?.accessory} mood={active ? 'busy' : 'success'} />
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{bot?.name ?? 'Bibu'}</Text>
              {job && active ? (
                <ShimmerText text={workStatus(ms, job)} style={s.status} />
              ) : (
                <Text style={s.status}>{job ? (job.status === 'done' ? 'Fertig' : job.status === 'failed' ? 'Fehlgeschlagen' : job.status === 'cancelled' ? 'Abgebrochen' : job.status) : ms.length ? 'Fertig' : 'Noch keine Arbeit'}</Text>
              )}
            </View>
            {started && (
              <View style={s.meta}>
                <Text style={s.metaBig}>{fmtDuration((ended ?? now) - started)}</Text>
                <Text style={s.metaSmall}>{steps === 1 ? '1 Schritt' : `${steps} Schritte`}</Text>
              </View>
            )}
          </View>
          {job?.title ? <Text style={s.task}>{job.title}</Text> : null}

          <View style={s.list}>
            {work.length === 0 ? (
              <Text style={s.empty}>{active ? 'Gerade gestartet, gleich kommen die ersten Schritte …' : 'Bei dieser Antwort gab es keine Arbeitsschritte.'}</Text>
            ) : (
              work.map((w, i) =>
                w.kind === 'thought' ? (
                  <ThoughtRow key={w.key} t={w.t} live={active && i === work.length - 1} />
                ) : w.kind === 'step' ? (
                  <StepRow key={w.key} c={w.c} />
                ) : (
                  <Text key={w.key} style={s.note}>
                    {w.part.text}
                  </Text>
                ),
              )
            )}
          </View>

          {!!answer && (
            <>
              <Text style={s.section}>Antwort</Text>
              <View style={s.answer}>
                <Markdown text={answer} />
              </View>
            </>
          )}
        </ScrollView>
      )}
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.grouped },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.grouped },
  content: { padding: 16, paddingBottom: 60, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, borderCurve: 'continuous', backgroundColor: C.cell },
  name: { fontSize: 19, fontWeight: '700', color: C.label },
  status: { fontSize: 15, color: C.secondary, marginTop: 2 },
  meta: { alignItems: 'flex-end' },
  metaBig: { fontSize: 17, fontWeight: '700', color: C.label, fontVariant: ['tabular-nums'] },
  metaSmall: { fontSize: 13, color: C.secondary },
  task: { fontSize: 15, color: C.secondary, marginHorizontal: 4 },
  list: { padding: 14, borderRadius: 20, borderCurve: 'continuous', backgroundColor: C.cell, gap: 4 },
  empty: { fontSize: 15, color: C.secondary, padding: 6 },
  note: { fontSize: 13, color: C.tertiary, paddingVertical: 4 },
  section: { fontSize: 13, fontWeight: '600', color: C.secondary, textTransform: 'uppercase', marginTop: 8, marginLeft: 4 },
  answer: { padding: 16, borderRadius: 20, borderCurve: 'continuous', backgroundColor: C.cell },
});
