import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BotFace } from '@/components/bot-face';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { ThreadDTO } from '@/lib/types';

// A new chat for the Chats tab: a name and the Bots in it (several make a group chat), or, with
// `thread`, which Bots are in an existing chat. The first chosen Bot is the chat's home.
export default function NewChat() {
  const { thread: threadId } = useLocalSearchParams<{ thread?: string }>();
  const { bots, threads, upsertThread } = useData();
  const { openThread } = useNav();
  const editing = threadId ? threads.find((t) => t.id === threadId) : undefined;
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [picked, setPicked] = useState<string[]>(editing ? editing.botIds : bots[0] ? [bots[0].id] : []);
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) => {
    if (editing && id === editing.projectId) return;
    haptic.select();
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  const save = async () => {
    const [home, ...rest] = picked;
    if (!home) return Alert.alert('Kein Bot', 'Wähl mindestens einen Bot.');
    if (!editing && !title.trim()) return Alert.alert('Thema fehlt', 'Gib dem Thread ein Thema.');
    setBusy(true);
    try {
      if (editing) {
        upsertThread(await api<ThreadDTO>(`/threads/${editing.id}/bots`, { method: 'PUT', body: { botIds: picked } }));
        haptic.success();
        router.back();
      } else {
        const t = await api<ThreadDTO>('/threads', { body: { projectId: home, kind: 'thread', title: title.trim(), topic: topic.trim() || undefined, botIds: rest } });
        upsertThread(t);
        haptic.success();
        router.back();
        setTimeout(() => openThread(t.id), 300);
      }
    } catch (e) {
      haptic.error();
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: editing ? 'Bots im Thread' : 'Neuer Thread' }} />
      <ScrollView style={s.root} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!editing && (
          <>
            <Text style={s.head}>Thema</Text>
            <TextInput style={s.input} value={title} onChangeText={setTitle} placeholder="Zum Beispiel Sommerurlaub 2027" placeholderTextColor={C.tertiary} autoFocus maxLength={120} />
            <Text style={s.head}>Worum geht es? (optional)</Text>
            <TextInput style={s.input} value={topic} onChangeText={setTopic} placeholder="Zum Beispiel Ziel finden, Budget 3000 €" placeholderTextColor={C.tertiary} maxLength={500} />
          </>
        )}
        <Text style={s.head}>Bots im Thread</Text>
        <View style={s.card}>
          {bots
            .filter((b) => !b.hidden || picked.includes(b.id))
            .map((b, i) => {
              const on = picked.includes(b.id);
              const home = editing ? b.id === editing.projectId : picked[0] === b.id && picked.length > 1;
              return (
                <Pressable key={b.id} onPress={() => toggle(b.id)} style={({ pressed }) => [s.row, i > 0 && s.sep, pressed && { backgroundColor: C.fill }]}>
                  <BotFace bot={b} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.name}>{b.name}</Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {home ? 'Zuhause des Threads' : b.label || (b.primary ? 'Haupt-Bot' : 'Bot')}
                    </Text>
                  </View>
                  <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={24} tintColor={on ? C.accent : C.tertiary} />
                </Pressable>
              );
            })}
        </View>
        <Text style={s.foot}>
          Mit mehreren Bots sprichst du einzelne mit @Name an, ohne Namen antwortet der erste. Bots legen auch selbst Threads an, wenn ein Thema eigenständig wird.
        </Text>
        <Pressable disabled={busy || !picked.length} onPress={save} style={({ pressed }) => [s.btn, (pressed || busy) && { opacity: 0.7 }]}>
          <Text style={s.btnText}>{editing ? 'Speichern' : 'Thread starten'}</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.grouped },
  content: { padding: 16, paddingBottom: 40 },
  head: { fontSize: 13, color: C.secondary, textTransform: 'uppercase', marginTop: 14, marginBottom: 6, marginLeft: 16 },
  input: { backgroundColor: C.cell, borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 16, height: 46, fontSize: 17, color: C.label },
  card: { backgroundColor: C.cell, borderRadius: 12, borderCurve: 'continuous', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 10 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  name: { fontSize: 17, fontWeight: '600', color: C.label },
  sub: { fontSize: 14, color: C.secondary },
  foot: { fontSize: 13, color: C.secondary, marginTop: 8, marginHorizontal: 16 },
  btn: { marginTop: 22, height: 52, borderRadius: 26, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 17, fontWeight: '600' },
});
