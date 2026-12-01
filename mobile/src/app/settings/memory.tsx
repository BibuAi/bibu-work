import { Button, Form, Host, Section, SwipeActions, Text, Toggle, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, lineLimit } from '@expo/ui/swift-ui/modifiers';
import { Stack } from 'expo-router';
import { ActionSheetIOS, Alert } from 'react-native';

import { confirm, Footer, useLoad, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';

type Memory = { id: string; text: string; projectId: string | null; source: 'user' | 'agent'; createdAt: string };

export default function MemorySettings() {
  const { me, refreshMe } = useAuth();
  const { projects } = useData();
  const list = useLoad(() => api<Memory[]>('/memories'));
  const { run } = useRun();
  const on = me?.settings.memoryEnabled ?? true;

  const scopeName = (id: string | null) => (id ? (projects.find((p) => p.id === id)?.name ?? 'Projekt') : 'Alle Chats');

  // Ask where the entry applies: all chats or one project.
  const pickScope = (current: string | null, done: (projectId: string | null) => void) => {
    if (projects.length === 0) return done(null);
    const options = ['Alle Chats', ...projects.map((p) => `Projekt ${p.name}`), 'Abbrechen'];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Gilt für', options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i === options.length - 1) return;
        done(i === 0 ? null : (projects[i - 1]?.id ?? current));
      },
    );
  };

  const add = () =>
    Alert.prompt('Eintrag hinzufügen', 'Was soll sich BibuWork merken?', (text) => {
      if (!text?.trim()) return;
      pickScope(null, (projectId) =>
        run(async () => {
          await api('/memories', { body: { text: text.trim(), projectId } });
          await list.reload();
        }),
      );
    });

  const edit = (m: Memory) =>
    Alert.prompt(
      'Eintrag bearbeiten',
      undefined,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Gilt für …',
          onPress: () =>
            pickScope(m.projectId, (projectId) =>
              run(async () => {
                await api(`/memories/${m.id}`, { method: 'PATCH', body: { text: m.text, projectId } });
                await list.reload();
              }),
            ),
        },
        {
          text: 'Sichern',
          style: 'default',
          onPress: (text?: string) => {
            if (!text?.trim()) return;
            run(async () => {
              await api(`/memories/${m.id}`, { method: 'PATCH', body: { text: text.trim(), projectId: m.projectId } });
              await list.reload();
            });
          },
        },
      ],
      'plain-text',
      m.text,
    );

  const remove = (m: Memory) =>
    run(async () => {
      await api(`/memories/${m.id}`, { method: 'DELETE' });
      list.setData((l) => (l ? l.filter((x) => x.id !== m.id) : l));
    });

  return (
    <>
      <Stack.Screen options={{ title: 'Memory' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section footer={<Footer>{'BibuWork berücksichtigt gespeicherte Einträge in jedem Schritt und darf selbst neue anlegen.'}</Footer>}>
            <Toggle
              label="Memory nutzen"
              systemImage="brain"
              isOn={on}
              onIsOnChange={(v) => {
                haptic.select();
                run(async () => {
                  await api('/settings', { method: 'PATCH', body: { memoryEnabled: v } });
                  await refreshMe();
                });
              }}
            />
            <Button label="Eintrag hinzufügen" systemImage="plus" onPress={add} />
          </Section>

          <Section
            title="Gemerkt"
            footer={list.data && list.data.length > 0 ? <Footer>{'Tippen zum Bearbeiten, nach links wischen zum Löschen.'}</Footer> : undefined}>
            {list.data === null ? (
              <Text>{list.error ?? 'Lädt …'}</Text>
            ) : list.data.length === 0 ? (
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{'Noch nichts gespeichert.'}</Text>
            ) : (
              list.data.map((m) => (
                <SwipeActions key={m.id}>
                  <Button onPress={() => edit(m)}>
                    <VStack alignment="leading" spacing={3}>
                      <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: on ? 'primary' : 'secondary' }), lineLimit(4)]}>{m.text}</Text>
                      <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                        {`${scopeName(m.projectId)}${m.source === 'agent' ? ' · von Bibu' : ''}`}
                      </Text>
                    </VStack>
                  </Button>
                  <SwipeActions.Actions edge="trailing">
                    <Button label="Löschen" systemImage="trash" role="destructive" onPress={() => remove(m)} />
                  </SwipeActions.Actions>
                </SwipeActions>
              ))
            )}
          </Section>

          {list.data && list.data.length > 0 && (
            <Section>
              <Button
                label="Alles löschen"
                role="destructive"
                onPress={() =>
                  confirm('Memory löschen?', 'Alles, was sich BibuWork gemerkt hat, wird gelöscht.', 'Alles löschen', () =>
                    run(async () => {
                      await api('/memories', { method: 'DELETE' });
                      await list.reload();
                    }),
                  )
                }
              />
            </Section>
          )}
        </Form>
      </Host>
    </>
  );
}
