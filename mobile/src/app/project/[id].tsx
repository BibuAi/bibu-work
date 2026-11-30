import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Markdown } from '@/components/markdown';
import { ThreadRow } from '@/components/thread-row';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';

export default function ProjectPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { projects, threads, reload } = useData();
  const { newChat } = useNav();
  const project = projects.find((p) => p.id === id);
  const chats = threads.filter((t) => t.projectId === id && !t.parentThreadId);

  const edit = () => {
    haptic.tap();
    router.push({ pathname: '/project-form', params: { id } });
  };

  const remove = () => {
    haptic.firm();
    Alert.alert(
      'Projekt löschen?',
      `„${project?.name}“ wird gelöscht. Die Chats darin bleiben als Chats ohne Projekt erhalten.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Nur Projekt löschen, Dateien behalten',
          onPress: () => doDelete(true),
        },
        { text: 'Löschen', style: 'destructive', onPress: () => doDelete(false) },
      ],
    );
  };

  const doDelete = async (keepFiles: boolean) => {
    try {
      await api(`/projects/${id}${keepFiles ? '?keepFiles=1' : ''}`, { method: 'DELETE' });
      haptic.success();
      await reload().catch(() => {});
      router.back();
    } catch (e) {
      haptic.error();
      Alert.alert('Löschen fehlgeschlagen', e instanceof Error ? e.message : String(e));
    }
  };

  if (!project)
    return (
      <View style={s.missing}>
        <Text style={s.muted}>Projekt nicht gefunden.</Text>
      </View>
    );

  return (
    <>
      <Stack.Screen options={{ title: project.name }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: C.grouped }}
        contentContainerStyle={s.content}>
        {project.private && (
          <View style={s.privateRow}>
            <SymbolView name="lock.fill" size={13} tintColor={C.secondary} />
            <Text style={s.muted}>Privat: läuft nur auf privat Runnern ohne Internet</Text>
          </View>
        )}

        <Pressable
          onPress={() => newChat(project.id)}
          style={({ pressed }) => [s.newChat, pressed && { opacity: 0.85 }]}>
          <SymbolView name="square.and.pencil" size={18} tintColor="#fff" weight="semibold" />
          <Text style={s.newChatText}>Neuer Chat in diesem Projekt</Text>
        </Pressable>

        <Text style={s.section}>Anweisungen</Text>
        <Pressable onPress={edit} style={({ pressed }) => [s.card, pressed && { opacity: 0.8 }]}>
          {project.instructions.trim() ? (
            <Markdown text={project.instructions} muted />
          ) : (
            <Text style={s.muted}>Keine Anweisungen. Tippe, um festzulegen, was der Agent hier immer beachten soll.</Text>
          )}
        </Pressable>

        <Text style={s.section}>{chats.length ? `Chats · ${chats.length}` : 'Chats'}</Text>
        {chats.length === 0 ? (
          <View style={s.card}>
            <Text style={s.muted}>Noch keine Chats in diesem Projekt.</Text>
          </View>
        ) : (
          <View style={s.group}>
            {chats.map((t, i) => (
              <ThreadRow key={t.id} thread={t} project={project.name} last={i === chats.length - 1} />
            ))}
          </View>
        )}

        <Text style={s.section}>Projekt</Text>
        <View style={s.group}>
          <Pressable onPress={edit} style={({ pressed }) => [s.action, pressed && { backgroundColor: C.fillStrong }]}>
            <SymbolView name="pencil" size={18} tintColor={C.accent} />
            <Text style={[s.actionText, { color: C.accent }]}>Name und Anweisungen bearbeiten</Text>
          </Pressable>
          <View style={s.sep} />
          <Pressable onPress={remove} style={({ pressed }) => [s.action, pressed && { backgroundColor: C.fillStrong }]}>
            <SymbolView name="trash" size={18} tintColor={C.red} />
            <Text style={[s.actionText, { color: C.red }]}>Projekt löschen</Text>
          </Pressable>
        </View>
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  content: { padding: 16, gap: 10, paddingBottom: 80 },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.grouped },
  muted: { fontSize: 15, color: C.secondary, lineHeight: 20 },
  privateRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  newChat: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 52,
    borderRadius: 26,
    backgroundColor: C.accent,
    marginTop: 4,
  },
  newChatText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  section: { fontSize: 15, fontWeight: '600', color: C.secondary, marginTop: 14, marginLeft: 4 },
  card: { backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', padding: 16 },
  group: { backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 15 },
  actionText: { fontSize: 16, fontWeight: '500' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator, marginLeft: 46 },
});
