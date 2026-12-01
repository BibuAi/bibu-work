import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { ApprovalCard } from '@/components/thread/approval-card';
import { useData } from '@/lib/data';
import { relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { NotificationDTO } from '@/lib/types';

const KIND_ICON: Record<string, SFSymbol> = {
  approval: 'hand.raised.fill',
  done: 'checkmark.circle.fill',
  error: 'exclamationmark.triangle.fill',
  paused: 'pause.circle.fill',
  checkpoint: 'flag.fill',
  update: 'bubble.left.fill',
};

const layout = LinearTransition.duration(260);

function Row({
  n,
  last,
  onCheck,
  onOpen,
}: {
  n: NotificationDTO;
  last: boolean;
  onCheck?: () => void;
  onOpen?: () => void;
}) {
  const done = !!n.readAt;
  return (
    <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} layout={layout} style={s.row}>
      <Pressable
        hitSlop={10}
        disabled={done}
        onPress={onCheck}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={done ? 'Erledigt' : 'Abhaken'}
        style={s.check}>
        <SymbolView
          name={done ? 'checkmark.circle.fill' : 'circle'}
          size={24}
          tintColor={done ? C.tertiary : C.accent}
          animationSpec={done ? { effect: { type: 'bounce' } } : undefined}
        />
      </Pressable>
      <Pressable
        disabled={!onOpen}
        onPress={onOpen}
        style={({ pressed }) => [s.main, !last && s.divider, pressed && { opacity: 0.6 }]}>
        <View style={s.line}>
          <SymbolView name={KIND_ICON[n.kind] ?? 'bell.fill'} size={13} tintColor={done ? C.tertiary : C.secondary} />
          <Text style={[s.title, done && s.doneText]} numberOfLines={1}>
            {n.title}
          </Text>
          <Text style={s.time}>{relTime(n.createdAt)}</Text>
        </View>
        {!!n.body && (
          <Text style={[s.body, done && s.doneText]} numberOfLines={3}>
            {n.body}
          </Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

export default function Inbox() {
  const { notifications, approvals, threads, markRead, markOneRead, reload } = useData();
  const { openThread } = useNav();
  const [refreshing, setRefreshing] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const title = new Map(threads.map((t) => [t.id, t.title]));
  const open = notifications.filter((n) => !n.readAt);
  const done = notifications.filter((n) => n.readAt);

  const check = (n: NotificationDTO) => {
    haptic.success();
    markOneRead(n.id);
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: C.grouped }}
      contentContainerStyle={s.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await reload().catch(() => {});
            setRefreshing(false);
          }}
        />
      }>
      {approvals.length > 0 && (
        <View style={{ gap: 12 }}>
          <Text style={s.section}>Wartet auf deine Freigabe</Text>
          {approvals.map((a) => (
            <ApprovalCard
              key={a.id}
              approval={a}
              threadTitle={title.get(a.threadId) ?? 'Chat'}
              onOpenThread={() => openThread(a.threadId)}
            />
          ))}
        </View>
      )}

      <View style={s.head}>
        <Text style={s.section}>{open.length ? `Neu · ${open.length}` : 'Neu'}</Text>
        {open.length > 1 && (
          <Text
            style={s.action}
            onPress={() => {
              haptic.success();
              markRead();
            }}>
            Alle abhaken
          </Text>
        )}
      </View>
      {open.length === 0 ? (
        <Animated.View entering={FadeIn} style={s.empty}>
          <SymbolView name="checkmark.circle" size={40} tintColor={C.tertiary} />
          <Text style={s.emptyText}>Alles erledigt</Text>
        </Animated.View>
      ) : (
        <Animated.View layout={layout} style={s.group}>
          {open.map((n, i) => (
            <Row
              key={n.id}
              n={n}
              last={i === open.length - 1}
              onCheck={() => check(n)}
              onOpen={
                n.threadId
                  ? () => {
                      markOneRead(n.id);
                      openThread(n.threadId!);
                    }
                  : undefined
              }
            />
          ))}
        </Animated.View>
      )}

      {done.length > 0 && (
        <>
          <Pressable
            style={s.head}
            onPress={() => {
              haptic.select();
              setShowDone((v) => !v);
            }}>
            <Text style={s.section}>Erledigt · {done.length}</Text>
            <Text style={s.action}>{showDone ? 'Ausblenden' : 'Einblenden'}</Text>
          </Pressable>
          {showDone && (
            <Animated.View entering={FadeIn.duration(200)} layout={layout} style={s.group}>
              {done.map((n, i) => (
                <Row
                  key={n.id}
                  n={n}
                  last={i === done.length - 1}
                  onOpen={n.threadId ? () => openThread(n.threadId!) : undefined}
                />
              ))}
            </Animated.View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 120 },
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 },
  section: { fontSize: 15, fontWeight: '600', color: C.secondary, marginLeft: 4 },
  action: { fontSize: 15, color: C.accent, marginRight: 4 },
  group: { backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  row: { flexDirection: 'row', paddingLeft: 12 },
  check: { paddingTop: 12, paddingRight: 10 },
  main: { flex: 1, paddingVertical: 12, paddingRight: 16, gap: 3 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  line: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  title: { flex: 1, fontSize: 16, fontWeight: '600', color: C.label },
  doneText: { color: C.tertiary, fontWeight: '400' },
  time: { fontSize: 13, color: C.secondary },
  body: { fontSize: 14, color: C.secondary, lineHeight: 19 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 36 },
  emptyText: { fontSize: 16, color: C.secondary },
});
