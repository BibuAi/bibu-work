import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ApprovalCard } from '@/components/thread/approval-card';
import { useData } from '@/lib/data';
import { relTime } from '@/lib/format';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';

const KIND_ICON: Record<string, SFSymbol> = {
  approval: 'hand.raised.fill',
  done: 'checkmark.circle.fill',
  error: 'exclamationmark.triangle.fill',
  paused: 'pause.circle.fill',
  checkpoint: 'flag.fill',
  update: 'bubble.left.fill',
};

export default function Inbox() {
  const { notifications, approvals, threads, markRead, reload } = useData();
  const { openThread } = useNav();
  const [refreshing, setRefreshing] = useState(false);
  const title = new Map(threads.map((t) => [t.id, t.title]));
  const hasUnread = notifications.some((n) => !n.readAt);

  return (
    <>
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
                threadTitle={title.get(a.threadId) ?? "Chat"}
                onOpenThread={() => openThread(a.threadId)}
              />
            ))}
          </View>
        )}

        <View style={s.histHead}>
          <Text style={s.section}>Verlauf</Text>
          {hasUnread && (
            <Text style={s.markRead} onPress={markRead}>
              Alle gelesen
            </Text>
          )}
        </View>
        {notifications.length === 0 ? (
          <View style={s.empty}>
            <SymbolView name="bell.slash" size={40} tintColor={C.tertiary} />
            <Text style={s.emptyText}>Keine Mitteilungen</Text>
          </View>
        ) : (
          <View style={s.group}>
            {notifications.map((n, i) => (
              <Pressable
                key={n.id}
                disabled={!n.threadId}
                onPress={() => n.threadId && openThread(n.threadId)}
                style={({ pressed }) => [s.row, pressed && { backgroundColor: C.fillStrong }]}>
                <View style={s.iconWrap}>
                  <SymbolView name={KIND_ICON[n.kind] ?? 'bell.fill'} size={18} tintColor={C.accent} />
                  {!n.readAt && <View style={s.dot} />}
                </View>
                <View style={[s.main, i < notifications.length - 1 && s.divider]}>
                  <View style={s.line}>
                    <Text style={[s.title, !n.readAt && { fontWeight: '700' }]} numberOfLines={1}>
                      {n.title}
                    </Text>
                    <Text style={s.time}>{relTime(n.createdAt)}</Text>
                  </View>
                  {!!n.body && (
                    <Text style={s.body} numberOfLines={3}>
                      {n.body}
                    </Text>
                  )}
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 120 },
  section: { fontSize: 15, fontWeight: '600', color: C.secondary, marginTop: 8, marginLeft: 4 },
  histHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  markRead: { fontSize: 15, color: C.accent, marginRight: 4 },
  group: { backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  row: { flexDirection: 'row', paddingLeft: 16 },
  iconWrap: { paddingTop: 14, width: 26 },
  dot: {
    position: 'absolute',
    top: 10,
    left: -8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.blue,
  },
  main: { flex: 1, marginLeft: 12, paddingVertical: 12, paddingRight: 16, gap: 3 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  line: { flexDirection: 'row', gap: 8, alignItems: 'baseline' },
  title: { flex: 1, fontSize: 16, fontWeight: '500', color: C.label },
  time: { fontSize: 13, color: C.secondary },
  body: { fontSize: 14, color: C.secondary, lineHeight: 19 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 60 },
  emptyText: { fontSize: 16, color: C.secondary },
});
