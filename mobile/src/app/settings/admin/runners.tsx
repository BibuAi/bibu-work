import { Button, Form, Host, Section, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, textSelection } from '@expo/ui/swift-ui/modifiers';
import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { showActions } from '@/components/list';
import { confirm, Field, Footer, useLoad, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';

type Runner = {
  id: string;
  name: string;
  labels: string[];
  capabilities: string[];
  version: string;
  connected: boolean;
  lastSeenAt: string;
  boxes: { threadId: string; running: boolean; lastUsedAt: string }[];
  managed: boolean;
  blocked: boolean;
  address: string | null;
  load: number | null;
  threads: number;
};

const parseLabels = (s?: string) =>
  (s ?? '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

function boxApiFrom(coreUrl: string) {
  const m = /^(?:ws|http)(s?):\/\/([^/]+)/i.exec(coreUrl);
  return m ? `http${m[1]}://${m[2]}/box-api/` : '';
}

function snippet(id: string, token: string, coreUrl: string, labels: string[]) {
  const privat = labels.includes('privat');
  return [
    'git clone <dein privates Repo> bibu-work && cd bibu-work',
    "cat > .env.runner <<'ENV'",
    `RUNNER_ID=${id}`,
    `RUNNER_TOKEN=${token}`,
    `CORE_URL=${coreUrl}`,
    `RUNNER_LABELS=${labels.join(',')}`,
    `EGRESS_CORE_API=${boxApiFrom(coreUrl)}`,
    'DOCKER_GUARD_TOKEN=<openssl rand -hex 24>',
    'BIBU_DATA_VOLUME=bibu-runner-data',
    'BOX_SUBNET_POOL=10.213.0.0/16',
    'BIBU_NET_PREFIX=10.216',
    `COMPOSE_PROFILES=${privat ? '' : 'egress'}`,
    'ENV',
    'docker compose -f docker-compose.runner.yml --env-file .env.runner up -d --build',
  ].join('\n');
}

export default function AdminRunners() {
  const list = useLoad(() => api<Runner[]>('/admin/runners'));
  const { run } = useRun();
  const [created, setCreated] = useState<{ id: string; token: string; labels: string[] } | null>(null);
  const [coreUrl, setCoreUrl] = useState('ws://10.0.0.1:4001/runner/ws');

  useEffect(() => {
    const t = setInterval(() => list.reload(), 10_000);
    return () => clearInterval(t);
  }, [list.reload]);

  const act = (fn: () => Promise<unknown>, done?: string) =>
    run(async () => {
      await fn();
      await list.reload();
    }, done);

  const add = () =>
    Alert.prompt('Runner hinzufügen', 'Name, zum Beispiel NAS im Keller', (name) => {
      if (!name?.trim()) return;
      Alert.prompt('Labels', 'Durch Komma getrennt, zum Beispiel home, privat. Optional.', (labelText) =>
        run(async () => {
          const labels = parseLabels(labelText);
          const r = await api<{ id: string; token: string }>('/admin/runners', { body: { name: name.trim(), labels } });
          setCreated({ ...r, labels });
          await list.reload();
        }),
      );
    });

  const open = (r: Runner) =>
    showActions(r.name, [
      {
        label: 'Labels ändern',
        run: () =>
          Alert.prompt(
            `Labels für ${r.name}`,
            'Durch Komma getrennt',
            (t) => act(() => api(`/admin/runners/${r.id}`, { method: 'PATCH', body: { labels: parseLabels(t) } })),
            'plain-text',
            r.labels.join(', '),
          ),
      },
      {
        label: 'Neues Token',
        run: () =>
          confirm('Neues Token?', 'Das alte Token wird sofort ungültig und der Runner getrennt.', 'Neues Token', () =>
            run(async () => {
              const x = await api<{ id: string; token: string }>(`/admin/runners/${r.id}/token`, { body: {} });
              setCreated({ ...x, labels: r.labels });
            }),
          ),
      },
      r.blocked
        ? { label: 'Entsperren', run: () => act(() => api(`/admin/runners/${r.id}`, { method: 'PATCH', body: { blocked: false } }), 'Entsperrt') }
        : {
            label: 'Sperren',
            run: () =>
              confirm('Runner sperren?', 'Der Runner wird getrennt und kann sich nicht mehr verbinden.', 'Sperren', () =>
                act(() => api(`/admin/runners/${r.id}`, { method: 'PATCH', body: { blocked: true } }), 'Gesperrt'),
              ),
          },
      {
        label: 'Entfernen',
        destructive: true,
        run: () =>
          confirm('Runner entfernen?', 'Chats, die an diesen Runner gebunden sind, laufen danach nicht mehr.', 'Entfernen', () =>
            act(() => api(`/admin/runners/${r.id}`, { method: 'DELETE' }), 'Entfernt'),
          ),
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: 'Runner' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          {created && (
            <Section
              title={`Runner ${created.id}`}
              footer={<Footer>{'Das Token wird nur jetzt angezeigt. Trag die Adresse ein, unter der der Runner den Core im privaten Netz erreicht.'}</Footer>}>
              <Field url value={coreUrl} placeholder="ws://10.0.0.1:4001/runner/ws" onChange={setCoreUrl} />
              <Text modifiers={[font({ size: 11, design: 'monospaced' }), textSelection(true)]}>
                {snippet(created.id, created.token, coreUrl, created.labels)}
              </Text>
              <Button
                label="Befehle kopieren"
                systemImage="doc.on.doc"
                onPress={async () => {
                  await Clipboard.setStringAsync(snippet(created.id, created.token, coreUrl, created.labels));
                  haptic.success();
                }}
              />
              <Button label="Fertig" onPress={() => setCreated(null)} />
            </Section>
          )}

          <Section>
            <Button label="Runner hinzufügen" systemImage="plus" onPress={add} />
          </Section>

          <Section
            footer={
              <Footer>
                {'Das Label privat heißt: kein Internet, keine Firecrawl und Browserless Werkzeuge, nur private Projekte. Tippe auf einen Runner für Aktionen.'}
              </Footer>
            }>
            {list.data === null ? (
              <Text>{list.error ?? 'Lädt …'}</Text>
            ) : list.data.length === 0 ? (
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{'Noch kein Runner.'}</Text>
            ) : (
              list.data.map((r) => {
                const backend = r.capabilities.find((c) => c.startsWith('backend:'))?.slice(8) ?? 'docker';
                const color = r.blocked ? '#FF453A' : r.connected ? '#30D158' : '#FF9F0A';
                return (
                  <Button key={r.id} onPress={() => open(r)}>
                    <VStack alignment="leading" spacing={3}>
                      <Text modifiers={[font({ weight: 'semibold' }), foregroundStyle({ type: 'hierarchical', style: 'primary' })]}>
                        {`${r.name}${r.labels.length ? ` · ${r.labels.join(', ')}` : ''}${r.blocked ? ' · gesperrt' : ''}`}
                      </Text>
                      <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(color)]}>
                        {r.blocked ? 'Gesperrt' : r.connected ? `Verbunden${r.address ? ` von ${r.address}` : ''} · Last ${r.load ?? 0}` : `Zuletzt ${relTime(r.lastSeenAt)}`}
                      </Text>
                      <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                        {`Backend ${backend} · KVM ${r.capabilities.includes('kvm') ? 'ja' : 'nein'} · ${r.threads} Chats · ${r.boxes.filter((b) => b.running).length} Boxen laufen${r.version ? ` · ${r.version}` : ''}`}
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
