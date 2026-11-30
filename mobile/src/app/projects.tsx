import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { useData } from '@/lib/data';
import { relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';

export default function Projects() {
  const { threads, projects, reload, loading } = useData();
  const [refreshing, setRefreshing] = useState(false);

  const create = () => {
    haptic.tap();
    router.push('/project-form');
  };

  const stats = (id: string) => {
    const chats = threads.filter((t) => t.projectId === id && !t.parentThreadId);
    return { count: chats.length, last: chats[0]?.lastActivityAt ?? null };
  };

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="plus" onPress={create} />
      </Stack.Toolbar>
      <FlatList
        data={projects}
        keyExtractor={(p) => p.id}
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
        }
        ListHeaderComponent={
          <Pressable onPress={create} style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.85 }]}>
            <SymbolView name="folder.badge.plus" size={19} tintColor="#fff" />
            <Text style={s.newText}>Neues Projekt</Text>
          </Pressable>
        }
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        renderItem={({ item: p }) => {
          const st = stats(p.id);
          return (
            <Pressable
              onPress={() => {
                haptic.tap();
                router.push({ pathname: '/project/[id]', params: { id: p.id } });
              }}
              style={({ pressed }) => [s.card, pressed && { backgroundColor: C.fillStrong }]}>
              <View style={s.icon}>
                <SymbolView name={p.private ? 'lock.fill' : 'folder.fill'} size={20} tintColor={C.accent} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={s.name} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={s.meta} numberOfLines={1}>
                  {st.count === 0 ? 'Noch keine Chats' : `${st.count} ${st.count === 1 ? 'Chat' : 'Chats'}`}
                  {st.last ? ` · ${relTime(st.last)}` : ''}
                  {p.instructions.trim() ? ' · mit Anweisungen' : ''}
                </Text>
              </View>
              <SymbolView name="chevron.right" size={13} tintColor={C.tertiary} weight="semibold" />
            </Pressable>
          );
        }}
        ListEmptyComponent={
          loading ? undefined : (
            <View style={s.empty}>
              <SymbolView name="folder" size={44} tintColor={C.tertiary} />
              <Text style={s.emptyTitle}>Noch keine Projekte</Text>
              <Text style={s.emptyText}>
                Projekte bündeln Chats mit gemeinsamen Anweisungen und Dateien.
              </Text>
            </View>
          )
        }
      />
    </>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, paddingBottom: 80 },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 52,
    borderRadius: 26,
    backgroundColor: C.accent,
    marginBottom: 18,
  },
  newText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 22,
    borderCurve: 'continuous',
    backgroundColor: C.cell,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: C.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 17, fontWeight: '600', color: C.label },
  meta: { fontSize: 14, color: C.secondary },
  empty: { alignItems: 'center', gap: 8, paddingTop: 60, paddingHorizontal: 40 },
  emptyTitle: { fontSize: 20, fontWeight: '600', color: C.label },
  emptyText: { fontSize: 15, color: C.secondary, textAlign: 'center' },
});
