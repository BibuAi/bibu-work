import { Button, Form, Host, Section, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle } from '@expo/ui/swift-ui/modifiers';
import { Stack } from 'expo-router';
import { Alert } from 'react-native';

import { showActions } from '@/components/list';
import { confirm, Footer, useLoad, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { usd } from '@/lib/format';

type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  disabled: boolean;
  createdAt: string;
  monthCostUsd: number;
  monthTokens: number;
  limitCostUsd: number | null;
  limitTokens: number | null;
  screenAllowed: boolean;
};

const num = (n: number) => n.toLocaleString('de-DE');

export default function AdminUsers() {
  const { me } = useAuth();
  const list = useLoad(() => api<AdminUser[]>('/admin/users'));
  const { run } = useRun();

  const act = (fn: () => Promise<unknown>, done?: string) => run(async () => {
    await fn();
    await list.reload();
  }, done);

  const budget = (u: AdminUser) =>
    Alert.prompt(
      `Kostenlimit für ${u.name}`,
      'Monatliches Limit in Dollar. Leer lassen für kein Limit.',
      (cost) =>
        Alert.prompt(
          'Tokenlimit',
          'Monatliches Tokenlimit. Leer lassen für kein Limit.',
          (tok) =>
            act(() =>
              api(`/admin/users/${u.id}/budget`, {
                method: 'PUT',
                body: {
                  monthlyCostUsd: cost?.trim() ? Number(cost.replace(',', '.')) : null,
                  monthlyTokens: tok?.trim() ? Math.round(Number(tok.replace(/\D/g, ''))) : null,
                },
              }),
            ),
          'plain-text',
          u.limitTokens?.toString() ?? '',
          'number-pad',
        ),
      'plain-text',
      u.limitCostUsd?.toString() ?? '',
      'decimal-pad',
    );

  const open = (u: AdminUser) =>
    showActions(u.name, [
      { label: 'Budget festlegen', run: () => budget(u) },
      ...(u.id === me?.user.id
        ? []
        : [
            {
              label: u.role === 'admin' ? 'Zum Nutzer machen' : 'Zum Admin machen',
              run: () => act(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: { role: u.role === 'admin' ? 'user' : 'admin' } })),
            },
            {
              label: u.disabled ? 'Entsperren' : 'Sperren',
              run: () => act(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: { disabled: !u.disabled } })),
            },
            {
              label: u.screenAllowed ? 'Bildschirm Stufe entziehen' : 'Bildschirm Stufe erlauben',
              run: () =>
                u.screenAllowed
                  ? act(() => api(`/admin/users/${u.id}/screen`, { method: 'PUT', body: { allowed: false } }))
                  : confirm(
                      'Bildschirm Stufe erlauben?',
                      `${u.name} darf Chats dann auf Bildschirm stellen. Jede Sitzung braucht trotzdem eine Freigabe.`,
                      'Erlauben',
                      () => act(() => api(`/admin/users/${u.id}/screen`, { method: 'PUT', body: { allowed: true } })),
                    ),
            },
            {
              label: 'Entfernen',
              destructive: true,
              run: () =>
                confirm('Nutzer entfernen?', `${u.name} und alle Daten dieses Kontos werden gelöscht.`, 'Entfernen', () =>
                  act(() => api(`/admin/users/${u.id}`, { method: 'DELETE' }), 'Entfernt'),
                ),
            },
          ]),
    ]);

  return (
    <>
      <Stack.Screen options={{ title: 'Nutzer' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section
            footer={
              <Footer>
                {'Beim Erreichen des Limits werden neue Aufgaben gesperrt und laufende Jobs am nächsten Prüfpunkt pausiert. Tippe auf einen Nutzer für Aktionen.'}
              </Footer>
            }>
            {list.data === null ? (
              <Text>{list.error ?? 'Lädt …'}</Text>
            ) : (
              list.data.map((u) => {
                const tags = [u.role === 'admin' ? 'Admin' : 'Nutzer', u.screenAllowed && 'Bildschirm', u.disabled && 'Gesperrt']
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <Button key={u.id} onPress={() => open(u)}>
                    <VStack alignment="leading" spacing={3}>
                      <Text modifiers={[font({ weight: 'semibold' }), foregroundStyle({ type: 'hierarchical', style: u.disabled ? 'secondary' : 'primary' })]}>
                        {u.name}
                      </Text>
                      <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{`${u.email} · ${tags}`}</Text>
                      <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                        {`Monat ${usd(u.monthCostUsd)}, ${num(u.monthTokens)} Tokens · Limit ${u.limitCostUsd !== null ? usd(u.limitCostUsd) : 'keins'}${u.limitTokens !== null ? `, ${num(u.limitTokens)} Tokens` : ''}`}
                      </Text>
                    </VStack>
                  </Button>
                );
              })
            )}
          </Section>
        </Form>
      </Host>
    </>
  );
}
