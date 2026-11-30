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
import { Alert } from 'react-native';

import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import type { ProjectDTO } from '@/lib/types';

// Sheet to create a project, or edit one when `id` is given. Same fields as the web dialog.
export default function ProjectForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { projects, reload } = useData();
  const existing = id ? projects.find((p) => p.id === id) : undefined;
  const nameState = useNativeState(existing?.name ?? '');
  const instrState = useNativeState(existing?.instructions ?? '');
  const [name, setName] = useState(existing?.name ?? '');
  const [instructions, setInstructions] = useState(existing?.instructions ?? '');
  const [priv, setPriv] = useState(existing?.private ?? false);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      haptic.warning();
      return Alert.alert('Name fehlt', 'Gib dem Projekt einen Namen.');
    }
    setBusy(true);
    try {
      const p = existing
        ? await api<ProjectDTO>(`/projects/${existing.id}`, {
            method: 'PATCH',
            body: { name: name.trim(), instructions },
          })
        : await api<ProjectDTO>('/projects', { body: { name: name.trim(), instructions, private: priv } });
      haptic.success();
      await reload().catch(() => {});
      router.back();
      if (!existing) setTimeout(() => router.push({ pathname: '/project/[id]', params: { id: p.id } }), 350);
    } catch (e) {
      haptic.error();
      Alert.alert('Speichern fehlgeschlagen', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: existing ? 'Projekt bearbeiten' : 'Neues Projekt' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section title="Name">
            <TextField
              text={nameState}
              placeholder="Zum Beispiel Steuer 2026"
              onTextChange={setName}
              autoFocus={!existing}
              modifiers={[textInputAutocapitalization('sentences')]}
            />
          </Section>
          <Section
            title="Anweisungen"
            footer={<Text>{'Was soll der Agent in diesem Projekt immer beachten? Optional.'}</Text>}>
            <TextField
              text={instrState}
              placeholder="Zum Beispiel: Antworte knapp, lege Ergebnisse im Ordner Berichte ab."
              axis="vertical"
              onTextChange={setInstructions}
              modifiers={[lineLimit(4)]}
            />
          </Section>
          <Section
            footer={
              <Text>
                {existing
                  ? 'Ob ein Projekt privat ist, lässt sich nachträglich nicht ändern.'
                  : 'Privat: Dateien und Arbeit nur auf privat Runnern ohne Internet. Lässt sich später nicht ändern.'}
              </Text>
            }>
            <Toggle
              label="Privat"
              systemImage="lock"
              isOn={priv}
              onIsOnChange={(v) => {
                haptic.select();
                setPriv(v);
              }}
              modifiers={existing ? [disabled()] : []}
            />
          </Section>
          <Section modifiers={[listRowBackground('#00000000')]}>
            <Button
              label={busy ? 'Speichert …' : existing ? 'Speichern' : 'Projekt anlegen'}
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
