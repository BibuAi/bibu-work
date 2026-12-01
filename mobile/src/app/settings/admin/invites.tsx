import { Button, Form, Host, Section, SwipeActions, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, lineLimit } from '@expo/ui/swift-ui/modifiers';
import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import { ActionSheetIOS, Alert, Share } from 'react-native';

import { showActions } from '@/components/list';
import { Footer, useLoad, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';

type Invite = { id: string; email: string | null; role: string; url: string; usedAt: string | null; expiresAt: string; createdAt: string };

const date = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminInvites() {
  const list = useLoad(() => api<Invite[]>('/admin/invites'));
  const { run } = useRun();

  const share = async (url: string) => {
    await Clipboard.setStringAsync(url);
    haptic.success();
    Share.share({ message: url });
  };

  const create = () =>
    Alert.prompt('Einladung erstellen', 'E-Mail Adresse (optional). Bindet die Einladung an diese Adresse.', (email) => {
      const options = ['Als Nutzer', 'Als Admin', 'Abbrechen'];
      ActionSheetIOS.showActionSheetWithOptions({ title: 'Rolle', options, cancelButtonIndex: 2 }, (i) => {
        if (i === 2) return;
        Alert.prompt(
          'Gültig für Tage',
          undefined,
          (days) =>
            run(async () => {
              const r = await api<{ url: string }>('/admin/invites', {
                body: { email: email?.trim() || undefined, role: i === 1 ? 'admin' : 'user', expiresInDays: Number(days) || 7 },
              });
              await list.reload();
              await share(r.url);
            }),
          'plain-text',
          '7',
          'number-pad',
        );
      });
    }, 'plain-text', '', 'email-address');

  const remove = (i: Invite) =>
    run(async () => {
      await api(`/admin/invites/${i.id}`, { method: 'DELETE' });
      await list.reload();
    });

  return (
    <>
      <Stack.Screen options={{ title: 'Einladungen' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section>
            <Button label="Einladung erstellen" systemImage="plus" onPress={create} />
          </Section>
          <Section footer={<Footer>{'Tippe zum Teilen, nach links wischen zum Löschen.'}</Footer>}>
            {list.data === null ? (
              <Text>{list.error ?? 'Lädt …'}</Text>
            ) : list.data.length === 0 ? (
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{'Noch keine Einladungen.'}</Text>
            ) : (
              list.data.map((i) => {
                const expired = new Date(i.expiresAt).getTime() < Date.now();
                const state = i.usedAt ? `Genutzt ${relTime(i.usedAt)}` : expired ? 'Abgelaufen' : `Gültig bis ${date(i.expiresAt)}`;
                return (
                  <SwipeActions key={i.id}>
                    <Button
                      onPress={() =>
                        showActions(i.email ?? 'Offene Einladung', [
                          ...(!i.usedAt && !expired ? [{ label: 'Link teilen', run: () => share(i.url) }] : []),
                          { label: 'Löschen', destructive: true, run: () => remove(i) },
                        ])
                      }>
                      <VStack alignment="leading" spacing={3}>
                        <Text modifiers={[font({ weight: 'semibold' }), foregroundStyle({ type: 'hierarchical', style: 'primary' })]}>
                          {`${i.email ?? 'Offene Einladung'} · ${i.role === 'admin' ? 'Admin' : 'Nutzer'}`}
                        </Text>
                        <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{state}</Text>
                        <Text modifiers={[font({ size: 12, design: 'monospaced' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' }), lineLimit(1)]}>
                          {i.url}
                        </Text>
                      </VStack>
                    </Button>
                    <SwipeActions.Actions edge="trailing">
                      <Button label="Löschen" systemImage="trash" role="destructive" onPress={() => remove(i)} />
                    </SwipeActions.Actions>
                  </SwipeActions>
                );
              })
            )}
          </Section>
        </Form>
      </Host>
    </>
  );
}
