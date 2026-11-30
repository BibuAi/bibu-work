import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { ThreadRow } from '@/components/thread-row';
import { useData } from '@/lib/data';
import { C } from '@/lib/theme';

export default function Search() {
  const { threads, projects } = useData();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const results = q
    ? threads.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.projectId && projectName.get(t.projectId)?.toLowerCase().includes(q)),
      )
    : threads.slice(0, 15);

  return (
    <>
      <Stack.SearchBar placeholder="Chats und Projekte" onChangeText={(e) => setQuery(e.nativeEvent.text)} />
      <FlatList
        data={results}
        keyExtractor={(t) => t.id}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        style={{ backgroundColor: C.grouped }}
        contentContainerStyle={s.content}
        ListHeaderComponent={<Text style={s.section}>{q ? `${results.length} Treffer` : 'Zuletzt aktiv'}</Text>}
        renderItem={({ item, index }) => (
          <View style={[s.cell, index === 0 && s.first, index === results.length - 1 && s.last]}>
            <ThreadRow
              thread={item}
              project={item.projectId ? projectName.get(item.projectId) : undefined}
              last={index === results.length - 1}
            />
          </View>
        )}
        ListEmptyComponent={
          <View style={s.empty}>
            <SymbolView name="magnifyingglass" size={36} tintColor={C.tertiary} />
            <Text style={s.emptyText}>Nichts gefunden für „{query}“</Text>
          </View>
        }
      />
    </>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 120 },
  section: { fontSize: 15, fontWeight: '600', color: C.secondary, paddingTop: 12, paddingBottom: 8, paddingHorizontal: 4 },
  cell: { overflow: 'hidden' },
  first: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderCurve: 'continuous' },
  last: { borderBottomLeftRadius: 22, borderBottomRightRadius: 22, borderCurve: 'continuous' },
  empty: { alignItems: 'center', gap: 10, paddingTop: 80 },
  emptyText: { fontSize: 16, color: C.secondary },
});
