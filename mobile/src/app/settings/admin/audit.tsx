import { Button, Form, Host, Section, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, lineLimit, textSelection } from '@expo/ui/swift-ui/modifiers';
import { Stack } from 'expo-router';
import { useState } from 'react';

import { Field, useLoad } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';

type Audit = {
  id: string;
  userName: string | null;
  tool: string;
  category: string;
  permissionMode: string;
  decision: string;
  status: string;
  durationMs: number | null;
  input: unknown;
  output: string | null;
  createdAt: string;
  threadId: string | null;
};

const date = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' });

export default function AdminAudit() {
  const [tool, setTool] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const list = useLoad(() => api<Audit[]>(`/admin/audit?limit=100${tool ? `&tool=${encodeURIComponent(tool)}` : ''}`), [tool]);
  const [more, setMore] = useState(false);

  const loadMore = async () => {
    const last = list.data?.[list.data.length - 1];
    if (!last) return;
    setMore(true);
    try {
      const r = await api<Audit[]>(`/admin/audit?limit=100${tool ? `&tool=${encodeURIComponent(tool)}` : ''}&before=${encodeURIComponent(last.createdAt)}`);
      list.setData((l) => [...(l ?? []), ...r]);
    } finally {
      setMore(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Protokoll' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section>
            <Field url value={tool} placeholder="Nach Werkzeug filtern, z. B. shell" onCommit={(v) => setTool(v.trim())} />
          </Section>
          <Section>
            {list.data === null ? (
              <Text>{list.error ?? 'Lädt …'}</Text>
            ) : list.data.length === 0 ? (
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{'Noch keine Einträge.'}</Text>
            ) : (
              list.data.map((a) => {
                const expanded = open === a.id;
                const ok = a.status === 'ok';
                return (
                  <Button
                    key={a.id}
                    onPress={() => {
                      haptic.select();
                      setOpen(expanded ? null : a.id);
                    }}>
                    <VStack alignment="leading" spacing={3}>
                      <Text modifiers={[font({ weight: 'semibold', design: 'monospaced' }), foregroundStyle(ok ? { type: 'hierarchical', style: 'primary' } : '#FF453A')]}>
                        {a.tool}
                      </Text>
                      <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                        {`${date(a.createdAt)} · ${a.userName ?? ''} · ${a.permissionMode} · ${a.decision}${ok ? '' : ' · Fehler'}${a.durationMs !== null ? ` · ${(a.durationMs / 1000).toFixed(1)} s` : ''}`}
                      </Text>
                      {expanded && (
                        <Text modifiers={[font({ size: 12, design: 'monospaced' }), textSelection(true), lineLimit(40)]}>
                          {JSON.stringify(a.input, null, 2)}
                        </Text>
                      )}
                      {expanded && !!a.output && (
                        <Text modifiers={[font({ size: 12, design: 'monospaced' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' }), textSelection(true), lineLimit(40)]}>
                          {a.output}
                        </Text>
                      )}
                    </VStack>
                  </Button>
                );
              })
            )}
          </Section>
          {list.data && list.data.length >= 100 && (
            <Section>
              <Button label={more ? 'Lädt …' : 'Mehr laden'} onPress={loadMore} />
            </Section>
          )}
        </Form>
      </Host>
    </>
  );
}
