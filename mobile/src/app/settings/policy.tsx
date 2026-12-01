import { Button, Form, Host, Section, Text } from '@expo/ui/swift-ui';
import { foregroundStyle } from '@expo/ui/swift-ui/modifiers';
import { Stack } from 'expo-router';

import { PolicyRows, type PolicyMap, type PolicyRule } from '@/components/policy-rows';
import { confirm, Footer, useLoad, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type PolicyData = { user: PolicyMap; admin: PolicyMap; approvalTimeoutMinutes: number };

export default function PolicySettings() {
  const { me, refreshMe } = useAuth();
  const rules = useLoad(() => api<PolicyRule[]>('/policy/rules'));
  const policy = useLoad(() => api<PolicyData>('/policy'));
  const kill = useLoad(() => api<{ ownId: string | null }>('/kill-switch'), [me?.killSwitch.active]);
  const { run } = useRun();

  const data = policy.data;
  const inherited = (key: string) => data?.admin[key] ?? rules.data?.find((r) => r.key === key)?.default ?? 'ask';

  const save = (next: PolicyMap) => {
    if (!data) return;
    policy.setData({ ...data, user: next });
    run(() => api('/policy', { method: 'PUT', body: { policy: next } })).then((ok) => {
      if (!ok) policy.reload();
    });
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Freigaben' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section
            title="Was darf BibuWork?"
            footer={
              <Footer>
                {`Regeln im Chat gehen vor, Verbote des Admins gelten immer. Unbeantwortete Anfragen gelten nach ${data?.approvalTimeoutMinutes ?? 30} Minuten als abgelehnt.`}
              </Footer>
            }>
            {data && rules.data ? (
              <PolicyRows rules={rules.data} value={data.user} inherited={inherited} inheritLabel="Vorgabe" onChange={save} />
            ) : (
              <Text>{policy.error ?? rules.error ?? 'Lädt …'}</Text>
            )}
          </Section>

          <Section
            title="Not-Aus"
            footer={
              <Footer>
                {me?.killSwitch.active
                  ? me.killSwitch.scope === 'global'
                    ? 'Für alle aktiv. Nur der Admin kann ihn aufheben.'
                    : `Aktiv${me.killSwitch.reason ? `: ${me.killSwitch.reason}` : ''}.`
                  : 'Stoppt sofort alle deine Jobs und Boxen und sperrt neue Werkzeugaufrufe.'}
              </Footer>
            }>
            {me?.killSwitch.active ? (
              kill.data?.ownId ? (
                <Button
                  label="Not-Aus aufheben"
                  systemImage="play.circle"
                  onPress={() =>
                    run(async () => {
                      await api(`/kill-switch/${kill.data!.ownId}`, { method: 'DELETE' });
                      await refreshMe();
                      await kill.reload();
                    }, 'Aufgehoben')
                  }
                />
              ) : (
                <Text modifiers={[foregroundStyle('#FF453A')]}>{'Not-Aus ist aktiv'}</Text>
              )
            ) : (
              <Button
                label="Alles stoppen"
                systemImage="stop.circle"
                role="destructive"
                onPress={() =>
                  confirm('Alles stoppen?', 'Bricht alle deine Jobs ab, stoppt die Boxen und sperrt neue Werkzeugaufrufe.', 'Alles stoppen', () =>
                    run(async () => {
                      await api('/kill-switch', { body: { reason: 'In der App ausgelöst' } });
                      await refreshMe();
                      await kill.reload();
                    }),
                  )
                }
              />
            )}
          </Section>
        </Form>
      </Host>
    </>
  );
}
