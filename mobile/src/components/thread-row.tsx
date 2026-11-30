import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { threadActions } from '@/components/shell/sidebar';
import { useData } from '@/lib/data';
import { relTime, STATUS } from '@/lib/format';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { ThreadDTO } from '@/lib/types';

export function ThreadRow({ thread, project, last }: { thread: ThreadDTO; project?: string; last?: boolean }) {
  const { upsertThread, removeThread } = useData();
  const { openThread } = useNav();
  const status = STATUS[thread.status];

  return (
    <Pressable
      onPress={() => openThread(thread.id)}
      onLongPress={() => threadActions(thread, { upsertThread, removeThread })}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: C.fillStrong }]}>
      <View style={[s.avatar, status && { backgroundColor: status.color }]}>
        <SymbolView
          name={status?.icon ?? (thread.pinned ? 'pin.fill' : thread.projectId ? 'folder.fill' : 'bubble.left.fill')}
          size={16}
          tintColor={status ? "#fff" : C.label}
        />
      </View>
      <View style={[s.main, !last && s.divider]}>
        <View style={s.line}>
          <Text style={s.title} numberOfLines={1}>
            {thread.title}
          </Text>
          <Text style={s.time}>{relTime(thread.lastActivityAt)}</Text>
        </View>
        <Text style={[s.sub, status && { color: status.color }]} numberOfLines={1}>
          {status?.label ?? project ?? 'Ohne Projekt'}
        </Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, backgroundColor: C.cell },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.fillStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: { flex: 1, marginLeft: 12, paddingVertical: 11, paddingRight: 16, gap: 2 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { flex: 1, fontSize: 16, fontWeight: '600', color: C.label },
  time: { fontSize: 13, color: C.secondary },
  sub: { fontSize: 14, color: C.secondary },
});
