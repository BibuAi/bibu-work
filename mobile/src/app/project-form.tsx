import {
  Button,
  Form,
  Host,
  Section,
  Text,
  TextField,
  Toggle,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  buttonStyle,
  controlSize,
  disabled,
  frame,
  lineLimit,
  listRowBackground,
  textInputAutocapitalization,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';

import { BibuLogo } from '@/components/bibu-logo';
import { BotFace } from '@/components/bot-face';
import { api } from '@/lib/api';
import { BOT_COLORS, EYE_SHAPES } from '@/lib/bots';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { BotDTO, ThreadDTO } from '@/lib/types';

// Sheet to create a Bot, or edit one when `id` is given: face (colour, eyes), name, role and job.
// Same fields as the web dialog.
export default function BotForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { bots, reload } = useData();
  const { openThread } = useNav();
  const existing = id ? bots.find((p) => p.id === id) : undefined;
  const used = new Set(bots.map((b) => b.color));
  const nameState = useNativeState(existing?.name ?? '');
  const labelState = useNativeState(existing?.label ?? '');
  const instrState = useNativeState(existing?.instructions ?? '');
  const [name, setName] = useState(existing?.name ?? '');
  const [label, setLabel] = useState(existing?.label ?? '');
  const [instructions, setInstructions] = useState(existing?.instructions ?? '');
  const [color, setColor] = useState(existing?.color ?? BOT_COLORS.find((c) => c.id !== 'ink' && !used.has(c.id))?.id ?? 'blue');
  const [eyes, setEyes] = useState(existing?.eyes ?? 'square');
  const [priv, setPriv] = useState(existing?.private ?? false);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      haptic.warning();
      return Alert.alert('Name fehlt', 'Gib dem Bot einen Namen.');
    }
    setBusy(true);
    try {
      const body = { name: name.trim(), label: label.trim(), color, eyes, instructions };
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
      <View style={s.face}>
        <BibuLogo size={78} color={color} eyes={eyes} mood={busy ? 'busy' : 'idle'} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pickRow}>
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
              <BotFace bot={{ color: c.id, eyes }} size={34} />
            </Pressable>
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pickRow}>
          {EYE_SHAPES.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => {
                haptic.select();
                setEyes(e.id);
              }}
              style={[s.eye, eyes === e.id && s.on]}>
              <BotFace bot={{ color, eyes: e.id }} size={24} />
              <RNText style={[s.eyeText, eyes === e.id && { color: C.label, fontWeight: '600' }]}>{e.name}</RNText>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <Host style={{ flex: 1 }}>
        <Form>
          <Section title="Name">
            <TextField
              text={nameState}
              placeholder="Zum Beispiel Recherche"
              onTextChange={setName}
              autoFocus={!existing}
              modifiers={[textInputAutocapitalization('sentences')]}
            />
          </Section>
          <Section title="Rolle">
            <TextField text={labelState} placeholder="Zum Beispiel Sucht und prüft Infos" onTextChange={setLabel} />
          </Section>
          <Section
            title="Aufgabe und Regeln"
            footer={<Text>{'Was macht der Bot, was darf er nicht ohne Rückfrage? Das bekommt er in jedem Chat.'}</Text>}>
            <TextField
              text={instrState}
              placeholder="Zum Beispiel: Prüft jede Quelle zweimal und nennt sie."
              axis="vertical"
              onTextChange={setInstructions}
              modifiers={[lineLimit(5)]}
            />
          </Section>
          {!existing && (
            <Section footer={<Text>{'Privat: arbeitet nur auf privat Runnern ohne Internet. Lässt sich später nicht ändern.'}</Text>}>
              <Toggle
                label="Privat"
                systemImage="lock"
                isOn={priv}
                onIsOnChange={(v) => {
                  haptic.select();
                  setPriv(v);
                }}
              />
            </Section>
          )}
          <Section modifiers={[listRowBackground('#00000000')]}>
            <Button
              label={busy ? 'Speichert …' : existing ? 'Speichern' : 'Bot anlegen'}
              onPress={save}
              modifiers={[
                buttonStyle('borderedProminent'),
                controlSize('large'),
                tint('#0A84FF'),
                frame({ maxWidth: 10000 }),
                ...(busy ? [disabled()] : []),
              ]}
            />
          </Section>
        </Form>
      </Host>
    </>
  );
}

const s = StyleSheet.create({
  face: { alignItems: 'center', paddingTop: 18, gap: 12, backgroundColor: C.grouped },
  pickRow: { paddingHorizontal: 16, gap: 8 },
  swatch: { padding: 4, borderRadius: 24, borderWidth: 2, borderColor: 'transparent' },
  on: { borderColor: C.accent },
  eye: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, paddingLeft: 8, paddingRight: 13, borderRadius: 20, borderWidth: 2, borderColor: C.separator },
  eyeText: { fontSize: 14, color: C.secondary },
});
