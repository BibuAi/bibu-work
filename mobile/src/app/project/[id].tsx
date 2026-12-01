import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BibuLogo } from '@/components/bibu-logo';
import { Markdown } from '@/components/markdown';
import { ThreadRow } from '@/components/thread-row';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { ThreadDTO } from '@/lib/types';

export default function ProjectPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { projects, threads, reload } = useData();
  const { newChat, openThread } = useNav();
  const project = projects.find((p) => p.id === id);
  const chats = threads.filter((t) => t.botIds.includes(id) && t.kind !== 'dm' && !t.parentThreadId);

  const openDM = async () => {
    try {
      const t = await api<ThreadDTO>(`/bots/${id}/dm`, { body: {} });
      openThread(t.id);
    } catch (e) {
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };

  const makePrimary = async () => {
    try {
      await api(`/bots/${id}`, { method: 'PATCH', body: { primary: true } });
      haptic.success();
      await reload().catch(() => {});
    } catch (e) {
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };

  const edit = () => {
    haptic.tap();
    router.push({ pathname: '/project-form', params: { id } });
  };

  const remove = () => {
    haptic.firm();
    Alert.alert(
      'Bot löschen?',
      `„${project?.name}“ wird mit seinem privaten Chat und Memory gelöscht. Andere Chats mit ihm gehen an den Haupt-Bot.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Löschen, Dateien behalten',
          onPress: () => doDelete(true),
        },
        { text: 'Löschen', style: 'destructive', onPress: () => doDelete(false) },
      ],
    );
  };

  const doDelete = async (keepFiles: boolean) => {
    try {
      await api(`/bots/${id}${keepFiles ? '?keepFiles=1' : ''}`, { method: 'DELETE' });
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
        <Text style={s.muted}>Bot nicht gefunden.</Text>
      </View>
    );

  return (
    <>
      <Stack.Screen options={{ title: project.name }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: C.grouped }}
        contentContainerStyle={s.content}>
        <View style={s.hero}>
          <BibuLogo size={84} color={project.color} eyes={project.eyes} />
          <Text style={s.heroName}>{project.name}</Text>
          <Text style={s.muted}>{project.label || (project.primary ? 'Haupt-Bot' : 'Bot')}</Text>
        </View>
        {project.private && (
          <View style={s.privateRow}>
            <SymbolView name="lock.fill" size={13} tintColor={C.secondary} />
            <Text style={s.muted}>Privat: läuft nur auf privat Runnern ohne Internet</Text>
          </View>
        )}

        <Pressable onPress={() => openDM().catch(() => {})} style={({ pressed }) => [s.newChat, pressed && { opacity: 0.85 }]}>
          <SymbolView name="bubble.left.fill" size={18} tintColor="#fff" weight="semibold" />
          <Text style={s.newChatText}>Privater Chat</Text>
        </Pressable>
        <View style={s.twoBtns}>
          <Pressable onPress={() => newChat(project.id, undefined, 'quick')} style={({ pressed }) => [s.smallBtn, pressed && { opacity: 0.8 }]}>
            <SymbolView name="sparkles" size={16} tintColor={C.accent} />
            <Text style={s.smallBtnText}>Schnellchat</Text>
          </Pressable>
          <Pressable onPress={() => newChat(project.id)} style={({ pressed }) => [s.smallBtn, pressed && { opacity: 0.8 }]}>
            <SymbolView name="square.and.pencil" size={16} tintColor={C.accent} />
            <Text style={s.smallBtnText}>Neuer Chat</Text>
          </Pressable>
        </View>

        <Text style={s.section}>Aufgabe und Regeln</Text>
        <Pressable onPress={edit} style={({ pressed }) => [s.card, pressed && { opacity: 0.8 }]}>
          {project.instructions.trim() ? (
            <Markdown text={project.instructions} muted />
          ) : (
            <Text style={s.muted}>Noch keine Aufgabe. Tippe, um festzulegen, was der Bot macht und was er beachten soll.</Text>
          )}
        </Pressable>

        <Text style={s.section}>{chats.length ? `Chats · ${chats.length}` : 'Chats'}</Text>
        {chats.length === 0 ? (
          <View style={s.card}>
            <Text style={s.muted}>Noch keine Chats mit diesem Bot außer dem privaten.</Text>
          </View>
        ) : (
          <View style={s.group}>
            {chats.map((t, i) => (
              <ThreadRow key={t.id} thread={t} project={project.name} last={i === chats.length - 1} />
            ))}
          </View>
        )}

        <Text style={s.section}>Bot</Text>
        <View style={s.group}>
          <Pressable onPress={edit} style={({ pressed }) => [s.action, pressed && { backgroundColor: C.fillStrong }]}>
            <SymbolView name="pencil" size={18} tintColor={C.accent} />
            <Text style={[s.actionText, { color: C.accent }]}>Aussehen, Name und Aufgabe bearbeiten</Text>
          </Pressable>
          {!project.primary && (
            <>
              <View style={s.sep} />
              <Pressable onPress={makePrimary} style={({ pressed }) => [s.action, pressed && { backgroundColor: C.fillStrong }]}>
                <SymbolView name="star" size={18} tintColor={C.accent} />
                <Text style={[s.actionText, { color: C.accent }]}>Zum Haupt-Bot machen</Text>
              </Pressable>
              <View style={s.sep} />
              <Pressable onPress={remove} style={({ pressed }) => [s.action, pressed && { backgroundColor: C.fillStrong }]}>
                <SymbolView name="trash" size={18} tintColor={C.red} />
                <Text style={[s.actionText, { color: C.red }]}>Bot löschen</Text>
              </Pressable>
            </>
          )}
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
  hero: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  heroName: { fontSize: 26, fontWeight: '700', color: C.label, marginTop: 8 },
  twoBtns: { flexDirection: 'row', gap: 10 },
  smallBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 23, backgroundColor: C.cell },
  smallBtnText: { fontSize: 16, fontWeight: '600', color: C.accent },
  section: { fontSize: 15, fontWeight: '600', color: C.secondary, marginTop: 14, marginLeft: 4 },
  card: { backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', padding: 16 },
  group: { backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 15 },
  actionText: { fontSize: 16, fontWeight: '500' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator, marginLeft: 46 },
});
