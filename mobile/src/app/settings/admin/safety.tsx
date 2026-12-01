import { Button, Form, Host, LabeledContent, Picker, Section, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { Stack } from 'expo-router';
import { useState } from 'react';

import { showActions } from '@/components/list';
import { PolicyRows, type PolicyMap, type PolicyRule } from '@/components/policy-rows';
import { confirm, Field, Footer, useLoad, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';

type KillRow = { id: string; scope: 'global' | 'user'; targetUserId: string | null; targetName: string | null; reason: string; createdByRole: string; createdAt: string };
type Egress = { defaultMode: 'none' | 'list' | 'open'; allowlist: string[]; runners: { id: string; name: string; egress: boolean }[] };
type Screen = { sessionMinutes: number; frameIntervalMs: number };
type User = { id: string; name: string };

const date = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

export default function AdminSafety() {
  const { refreshMe } = useAuth();
  const kills = useLoad(() => api<KillRow[]>('/admin/kill-switches'));
  const users = useLoad(() => api<User[]>('/admin/users'));
  const rules = useLoad(() => api<PolicyRule[]>('/policy/rules'));
  const policy = useLoad(() => api<{ policy: PolicyMap; approvalTimeoutMinutes: number }>('/admin/policy'));
  const egress = useLoad(() => api<Egress>('/admin/egress'));
  const screen = useLoad(() => api<Screen>('/admin/screen'));
  const [allowText, setAllowText] = useState<string | null>(null);
  const { run } = useRun();

  const activate = (scope: 'global' | 'user', user?: User) =>
    confirm(
      scope === 'global' ? 'Alles für alle stoppen?' : `Alles für ${user?.name} stoppen?`,
      'Bricht die betroffenen Jobs sofort ab, stoppt die Boxen auf allen Runnern und sperrt neue Werkzeugaufrufe, bis der Not-Aus aufgehoben wird.',
      'Not-Aus auslösen',
      () =>
        run(async () => {
          const r = await api<{ jobs: number; boxes: number }>('/admin/kill-switches', {
            body: { scope, userId: user?.id, reason: 'Vom Admin in der App ausgelöst' },
          });
          await kills.reload();
          await refreshMe();
          return r;
        }, 'Gestoppt'),
    );

  const savePolicy = (next: PolicyMap, minutes = policy.data?.approvalTimeoutMinutes ?? 30) => {
    if (!policy.data) return;
    policy.setData({ policy: next, approvalTimeoutMinutes: minutes });
    run(() => api('/admin/policy', { method: 'PATCH', body: { policy: next, approvalTimeoutMinutes: minutes } }));
  };

  const saveEgress = (body: Partial<Pick<Egress, 'defaultMode' | 'allowlist'>>) =>
    run(async () => {
      const next = await api<Pick<Egress, 'defaultMode' | 'allowlist'>>('/admin/egress', { method: 'PATCH', body });
      egress.setData((e) => (e ? { ...e, ...next } : e));
      setAllowText(null);
    });

  const saveScreen = (next: Screen) => {
    screen.setData(next);
    run(() => api('/admin/screen', { method: 'PUT', body: next }));
  };

  const builtin = (key: string) => rules.data?.find((r) => r.key === key)?.default ?? 'ask';

  return (
    <>
      <Stack.Screen options={{ title: 'Sicherheit' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section title="Not-Aus">
            <Button label="Alles für alle stoppen" systemImage="stop.circle" role="destructive" onPress={() => activate('global')} />
            <Button
              label="Für einen Nutzer stoppen …"
              systemImage="person.crop.circle.badge.xmark"
              onPress={() => showActions('Nutzer wählen', (users.data ?? []).map((u) => ({ label: u.name, run: () => activate('user', u) })))}
            />
          </Section>

          <Section title="Aktive Not-Aus">
            {kills.data === null ? (
              <Text>{kills.error ?? 'Lädt …'}</Text>
            ) : kills.data.length === 0 ? (
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{'Keiner aktiv.'}</Text>
            ) : (
              kills.data.map((k) => (
                <Button
                  key={k.id}
                  onPress={() =>
                    showActions(k.scope === 'global' ? 'Global' : (k.targetName ?? 'Nutzer'), [
                      {
                        label: 'Aufheben',
                        run: () =>
                          run(async () => {
                            await api(`/admin/kill-switches/${k.id}`, { method: 'DELETE' });
                            await kills.reload();
                            await refreshMe();
                          }, 'Aufgehoben'),
                      },
                    ])
                  }>
                  <VStack alignment="leading" spacing={3}>
                    <Text modifiers={[font({ weight: 'semibold' }), foregroundStyle('#FF453A')]}>
                      {`${k.scope === 'global' ? 'Global' : (k.targetName ?? 'Nutzer')} · ${k.createdByRole === 'admin' ? 'vom Admin' : 'vom Nutzer'}`}
                    </Text>
                    <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                      {`${k.reason || 'Ohne Grund'} · seit ${date(k.createdAt)}`}
                    </Text>
                  </VStack>
                </Button>
              ))
            )}
          </Section>

          {egress.data && (
            <Section
              title="Netz der Boxen"
              footer={
                <Footer>
                  {`Private Netze, Host und Metadaten Adressen sind immer gesperrt. ${
                    egress.data.runners.length === 0
                      ? 'Kein Runner verbunden.'
                      : egress.data.runners.map((r) => `${r.name}: ${r.egress ? 'Egress Proxy aktiv' : 'ohne Egress Proxy, nur Kein Netz'}`).join(' · ')
                  }`}
                </Footer>
              }>
              <Picker
                label="Standard für neue Chats"
                selection={egress.data.defaultMode}
                onSelectionChange={(v) => {
                  haptic.select();
                  saveEgress({ defaultMode: v as Egress['defaultMode'] });
                }}
                modifiers={[pickerStyle('menu')]}>
                <Text modifiers={[tag('none')]}>Kein Netz</Text>
                <Text modifiers={[tag('list')]}>Nur Liste</Text>
                <Text modifiers={[tag('open')]}>Offen</Text>
              </Picker>
              <Field
                multiline
                url
                value={allowText ?? egress.data.allowlist.join('\n')}
                placeholder="Erlaubte Domains, eine pro Zeile"
                onChange={setAllowText}
              />
              {allowText !== null && (
                <Button
                  label="Liste speichern"
                  onPress={() => saveEgress({ allowlist: allowText.split(/\s+/).map((x) => x.trim()).filter(Boolean) })}
                />
              )}
            </Section>
          )}

          {screen.data && (
            <Section title="Bildschirm Stufe" footer={<Footer>{'Jede Sitzung braucht eine Freigabe und endet danach automatisch. Freigeschaltet wird die Stufe pro Nutzer.'}</Footer>}>
              <LabeledContent label="Sitzung (Minuten)">
                <Field
                  numeric
                  value={String(screen.data.sessionMinutes)}
                  onCommit={(v) => saveScreen({ ...screen.data!, sessionMinutes: Math.min(240, Math.max(1, Math.round(Number(v) || 1))) })}
                />
              </LabeledContent>
              <LabeledContent label="Bildabstand (ms)">
                <Field
                  numeric
                  value={String(screen.data.frameIntervalMs)}
                  onCommit={(v) => saveScreen({ ...screen.data!, frameIntervalMs: Math.min(10_000, Math.max(500, Math.round(Number(v) || 500))) })}
                />
              </LabeledContent>
            </Section>
          )}

          {policy.data && rules.data && (
            <Section
              title="Vorgaben für Freigaben"
              footer={<Footer>{'Gilt für alle, solange sie nichts anderes festlegen. Was du hier verbietest, können Nutzer nicht lockern.'}</Footer>}>
              <PolicyRows rules={rules.data} value={policy.data.policy} inherited={builtin} inheritLabel="Eingebaut" onChange={(n) => savePolicy(n)} />
              <LabeledContent label="Zeitlimit (Minuten)">
                <Field
                  numeric
                  value={String(policy.data.approvalTimeoutMinutes)}
                  onCommit={(v) => {
                    const n = Math.round(Number(v));
                    if (Number.isFinite(n) && n >= 1 && n <= 1440) savePolicy(policy.data!.policy, n);
                  }}
                />
              </LabeledContent>
            </Section>
          )}
        </Form>
      </Host>
    </>
  );
}
