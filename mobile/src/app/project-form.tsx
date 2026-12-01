import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { BibuLogo } from '@/components/bibu-logo';
import { BotFace } from '@/components/bot-face';
import { api } from '@/lib/api';
import { BOT_COLORS, EYE_SHAPES } from '@/lib/bots';
import { BOT_ACCESSORIES, BOT_SHAPES } from '@/lib/botshapes';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { BotDTO, ThreadDTO } from '@/lib/types';

// Sheet to create a Bot, or edit one when `id` is given: face (colour, eyes), name, role and job.
// Same fields as the web dialog. Bots can change these themselves too (tool update_bot).
export default function BotForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { bots, reload } = useData();
  const { openThread } = useNav();
  const existing = id ? bots.find((p) => p.id === id) : undefined;
  const used = new Set(bots.map((b) => b.color));
  const [name, setName] = useState(existing?.name ?? '');
  const [label, setLabel] = useState(existing?.label ?? '');
  const [instructions, setInstructions] = useState(existing?.instructions ?? '');
  const [color, setColor] = useState(existing?.color ?? BOT_COLORS.find((c) => c.id !== 'ink' && !used.has(c.id))?.id ?? 'blue');
  const [eyes, setEyes] = useState(existing?.eyes ?? 'square');
  const [shape, setShape] = useState(existing?.shape ?? 'ball');
  const [accessory, setAccessory] = useState(existing?.accessory ?? 'none');
  const [priv, setPriv] = useState(existing?.private ?? false);
  const [screen, setScreen] = useState(existing?.screen ?? false);
  const [queue, setQueue] = useState(existing?.busyMode === 'queue');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      haptic.warning();
      return Alert.alert('Name fehlt', 'Gib dem Bot einen Namen.');
    }
    setBusy(true);
    try {
      const body = { name: name.trim(), label: label.trim(), color, eyes, shape, accessory, instructions, screen, busyMode: queue ? 'queue' : 'steer' };
      const b = existing
        ? await api<BotDTO>(`/bots/${existing.id}`, { method: 'PATCH', body })
        : await api<BotDTO>('/bots', { body: { ...body, private: priv } });
      haptic.success();
      await reload().catch(() => {});
      router.back();
      if (!existing) {
        const dm = await api<ThreadDTO>(`/bots/${b.id}/dm`, { body: {} });
        setTimeout(() => openThread(dm.id), 300);
      }
    } catch (e) {
      haptic.error();
      Alert.alert('Speichern fehlgeschlagen', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: existing ? 'Bot bearbeiten' : 'Neuer Bot' }} />
      <ScrollView
        style={s.root}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive">
        <View style={s.face}>
          <BibuLogo size={96} color={color} eyes={eyes} shape={shape} accessory={accessory} mood={busy ? 'busy' : 'idle'} />
        </View>

        <Text style={s.head}>Farbe</Text>
        <View style={s.swatches}>
          {BOT_COLORS.map((c) => (
            <Pressable
              key={c.id}
              accessibilityLabel={c.name}
              accessibilityState={{ selected: color === c.id }}
              onPress={() => {
                haptic.select();
                setColor(c.id);
              }}
              style={[s.swatch, color === c.id && s.on]}>
              <BotFace bot={{ color: c.id, eyes, shape }} size={38} />
            </Pressable>
          ))}
        </View>

        <Text style={s.head}>Augen</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.eyeRow} style={s.eyeScroll}>
          {EYE_SHAPES.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => {
                haptic.select();
                setEyes(e.id);
              }}
              style={[s.eye, eyes === e.id && s.on]}>
              <BotFace bot={{ color, eyes: e.id, shape }} size={24} />
              <Text style={[s.eyeText, eyes === e.id && s.eyeTextOn]}>{e.name}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={s.head}>Form</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.eyeRow} style={s.eyeScroll}>
          {BOT_SHAPES.map((sh) => (
            <Pressable
              key={sh.id}
              onPress={() => {
                haptic.select();
                setShape(sh.id);
              }}
              style={[s.eye, shape === sh.id && s.on]}>
              <BotFace bot={{ color, eyes, shape: sh.id }} size={24} />
              <Text style={[s.eyeText, shape === sh.id && s.eyeTextOn]}>{sh.name}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={s.head}>Zubehör</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.eyeRow} style={s.eyeScroll}>
          {BOT_ACCESSORIES.map((ac) => (
            <Pressable
              key={ac.id}
              onPress={() => {
                haptic.select();
                setAccessory(ac.id);
              }}
              style={[s.eye, accessory === ac.id && s.on]}>
              <BotFace bot={{ color, eyes, shape, accessory: ac.id }} size={26} />
              <Text style={[s.eyeText, accessory === ac.id && s.eyeTextOn]}>{ac.name}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={s.head}>Name</Text>
        <TextInput
          style={s.input}
          value={name}
          onChangeText={setName}
          placeholder="Zum Beispiel Recherche"
          placeholderTextColor={C.tertiary}
          autoFocus={!existing}
          autoCapitalize="sentences"
          returnKeyType="next"
        />

        <Text style={s.head}>Rolle</Text>
        <TextInput style={s.input} value={label} onChangeText={setLabel} placeholder="Zum Beispiel Sucht und prüft Infos" placeholderTextColor={C.tertiary} maxLength={60} />

        <Text style={s.head}>Aufgabe und Regeln</Text>
        <TextInput
          style={[s.input, s.area]}
          value={instructions}
          onChangeText={setInstructions}
          placeholder="Was macht der Bot, was darf er nicht ohne Rückfrage? Das bekommt er in jedem Chat."
          placeholderTextColor={C.tertiary}
          multiline
          textAlignVertical="top"
        />
        <Text style={s.foot}>Der Bot kann das auch selbst ändern, sag ihm einfach im Chat, wie er heißen oder was er machen soll.</Text>

        <View style={s.toggle}>
          <SymbolView name="display" size={18} tintColor={C.secondary} />
          <View style={{ flex: 1 }}>
            <Text style={s.toggleText}>Bildschirm in der VM</Text>
            <Text style={s.toggleSub}>Der Bot kann einen Desktop mit Maus und Tastatur bedienen. Jede Sitzung braucht deine Freigabe.</Text>
          </View>
          <Switch
            value={screen}
            onValueChange={(v) => {
              haptic.select();
              setScreen(v);
            }}
          />
        </View>
        <View style={s.toggle}>
          <SymbolView name="tray.full" size={18} tintColor={C.secondary} />
          <View style={{ flex: 1 }}>
            <Text style={s.toggleText}>Erst fertig arbeiten</Text>
            <Text style={s.toggleSub}>Schreibst du, während der Bot arbeitet, kommt deine Nachricht danach dran. Aus: er liest sie beim nächsten Schritt.</Text>
          </View>
          <Switch
            value={queue}
            onValueChange={(v) => {
              haptic.select();
              setQueue(v);
            }}
          />
        </View>
        {!existing && (
          <View style={s.toggle}>
            <SymbolView name="lock" size={18} tintColor={C.secondary} />
            <View style={{ flex: 1 }}>
              <Text style={s.toggleText}>Privat</Text>
              <Text style={s.toggleSub}>Nur auf privat Runnern ohne Internet. Lässt sich später nicht ändern.</Text>
            </View>
            <Switch
              value={priv}
              onValueChange={(v) => {
                haptic.select();
                setPriv(v);
              }}
            />
          </View>
        )}

        <Pressable disabled={busy} onPress={save} style={({ pressed }) => [s.btn, (pressed || busy) && { opacity: 0.7 }]}>
          <Text style={s.btnText}>{busy ? 'Speichert …' : existing ? 'Speichern' : 'Bot anlegen'}</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.grouped },
  content: { paddingHorizontal: 16, paddingBottom: 60 },
  face: { alignItems: 'center', paddingVertical: 14 },
  head: { fontSize: 13, fontWeight: '600', color: C.secondary, textTransform: 'uppercase', marginTop: 18, marginBottom: 8, marginLeft: 4 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  swatch: { padding: 3, borderRadius: 26, borderWidth: 2.5, borderColor: 'transparent' },
  on: { borderColor: C.accent },
  eyeScroll: { marginHorizontal: -16 },
  eyeRow: { paddingHorizontal: 16, gap: 8 },
  eye: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 42, paddingLeft: 8, paddingRight: 14, borderRadius: 21, borderWidth: 2, borderColor: C.separator, backgroundColor: C.cell },
  eyeText: { fontSize: 15, color: C.secondary },
  eyeTextOn: { color: C.label, fontWeight: '600' },
  input: { backgroundColor: C.cell, borderRadius: 12, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, color: C.label },
  area: { minHeight: 130 },
  foot: { fontSize: 13, color: C.secondary, marginTop: 8, marginHorizontal: 4, lineHeight: 18 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 22, padding: 14, borderRadius: 12, borderCurve: 'continuous', backgroundColor: C.cell },
  toggleText: { fontSize: 17, color: C.label },
  toggleSub: { fontSize: 13, color: C.secondary, marginTop: 2 },
  btn: { marginTop: 26, height: 52, borderRadius: 26, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 17, fontWeight: '600' },
});
