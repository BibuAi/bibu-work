import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Group, Item, ListPage, Placeholder, PillButton, Spinner, Status } from '@/components/list';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { JobDTO, WorkflowDTO, WorkflowRun } from '@/lib/types';

const RUN: Record<JobDTO['status'], { label: string; color: string }> = {
  queued: { label: 'Wartet', color: '#8E8E93' },
  running: { label: 'Läuft', color: '#0A84FF' },
  paused: { label: 'Pausiert', color: '#FF9F0A' },
  waiting: { label: 'Wartet auf Freigabe', color: '#FF9F0A' },
  cancelled: { label: 'Abgebrochen', color: '#8E8E93' },
  done: { label: 'Fertig', color: '#30D158' },
  failed: { label: 'Fehlgeschlagen', color: '#FF453A' },
};
const TRIGGER: Record<string, string> = {
  manual: 'Manuell',
  cron: 'Zeitplan',
  webhook: 'Webhook',
  wake: 'Wake up',
  watch_mail: 'Mail',
  watch_folder: 'Ordner',
};

function Details({ wf }: { wf: WorkflowDTO }) {
  const { openThread } = useNav();
  const { jobTick } = useData();
  const [runs, setRuns] = useState<WorkflowRun[] | null>(null);
  useEffect(() => {
    api<{ runs: WorkflowRun[] }>(`/workflows/${wf.id}`)
      .then((r) => setRuns(r.runs))
      .catch(() => setRuns([]));
  }, [wf.id, jobTick]);

  return (
    <Animated.View entering={FadeIn.duration(180)} style={{ gap: 12 }}>
      <View style={{ gap: 6 }}>
        <Text style={s.head}>Schritte</Text>
        {wf.steps.map((st, i) => (
          <View key={st.id} style={s.step}>
            <Text style={s.stepNo}>{i + 1}</Text>
            <Text style={s.stepText}>{st.title}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 6 }}>
        <Text style={s.head}>Letzte Läufe</Text>
        {!runs ? (
          <ActivityIndicator style={{ alignSelf: 'flex-start' }} />
        ) : runs.length === 0 ? (
          <Text style={s.stepText}>Noch nie gelaufen.</Text>
        ) : (
          runs.slice(0, 6).map((r) => (
            <Pressable
              key={r.id}
              onPress={() => {
                haptic.tap();
                openThread(r.threadId);
              }}
              style={({ pressed }) => [s.run, pressed && { opacity: 0.6 }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Status label={RUN[r.status].label} color={RUN[r.status].color} />
                <Text style={s.runMeta}>
                  {TRIGGER[r.trigger] ?? r.trigger} · {relTime(r.createdAt)} · Schritt {Math.min(r.currentStep + 1, wf.steps.length)} von{' '}
                  {wf.steps.length}
                </Text>
              </View>
              <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} weight="semibold" />
            </Pressable>
          ))
        )}
      </View>
    </Animated.View>
  );
}

export default function Workflows() {
  const [list, setList] = useState<WorkflowDTO[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => setList(await api<WorkflowDTO[]>('/workflows')), []);
  useEffect(() => {
    load().catch(() => setList([]));
  }, [load]);

  return (
    <ListPage onRefresh={load}>
      {!list ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Placeholder
          icon="point.3.connected.trianglepath.dotted"
          title="Noch keine Workflows"
          text="Workflows legst du in der Web-Oberfläche an. Hier startest du sie und verfolgst ihre Läufe."
        />
      ) : (
        <Group>
          {list.map((wf, i) => (
            <Item
              key={wf.id}
              icon="point.3.connected.trianglepath.dotted"
              title={wf.name}
              subtitle={wf.description}
              meta={`${wf.steps.length} ${wf.steps.length === 1 ? 'Schritt' : 'Schritte'}${wf.params.length ? `, ${wf.params.length} Parameter` : ''}${wf.lastRunAt ? ` · zuletzt ${relTime(wf.lastRunAt)}` : ''}`}
              last={i === list.length - 1}
              onPress={() => {
                haptic.select();
                setOpen((o) => (o === wf.id ? null : wf.id));
              }}
              trailing={
                <PillButton label="Starten" icon="play.fill" onPress={() => router.push({ pathname: '/workflow-run', params: { id: wf.id } })} />
              }>
              {open === wf.id && <Details wf={wf} />}
            </Item>
          ))}
        </Group>
      )}
    </ListPage>
  );
}

const s = StyleSheet.create({
  head: { fontSize: 13, fontWeight: '600', color: C.secondary },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepNo: {
    width: 20,
    height: 20,
    borderRadius: 10,
    overflow: 'hidden',
    textAlign: 'center',
    lineHeight: 20,
    fontSize: 11,
    fontWeight: '700',
    color: C.secondary,
    backgroundColor: C.fill,
  },
  stepText: { flex: 1, fontSize: 14, color: C.secondary },
  run: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  runMeta: { fontSize: 12.5, color: C.tertiary },
});
