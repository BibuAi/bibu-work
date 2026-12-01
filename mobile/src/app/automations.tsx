import * as Clipboard from 'expo-clipboard';
import type { SFSymbol } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Switch } from 'react-native';

import { Chips, Group, Item, ListPage, Note, Placeholder, showActions, Spinner, Status, type Action } from '@/components/list';
import { api } from '@/lib/api';
import { relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { AutomationDTO, WorkflowDTO } from '@/lib/types';

type Tab = 'cron' | 'webhook' | 'watch' | 'wake';

const CRON_PRESETS: Record<string, string> = {
  '0 8 * * *': 'Täglich um 8 Uhr',
  '0 8 * * 1': 'Montags um 8 Uhr',
  '0 * * * *': 'Stündlich',
  '*/15 * * * *': 'Alle 15 Minuten',
  '0 18 * * 1-5': 'Werktags um 18 Uhr',
};

const ICON: Record<AutomationDTO['kind'], SFSymbol> = {
  cron: 'calendar.badge.clock',
  webhook: 'link',
  wake: 'alarm',
  watch_mail: 'envelope',
  watch_folder: 'folder',
};

function describe(a: AutomationDTO): string {
  const c = a.config as Record<string, string | number | undefined>;
  switch (a.kind) {
    case 'cron':
      return CRON_PRESETS[String(c.cron)] ?? `Cron ${c.cron} (${c.timezone ?? 'Europe/Berlin'})`;
    case 'watch_mail':
      return `${c.user ?? ''} · ${c.mailbox ?? 'INBOX'} · alle ${c.intervalMinutes ?? 5} min`;
    case 'watch_folder':
      return `${c.path ?? ''}${c.pattern ? ` (${c.pattern})` : ''} · alle ${c.intervalMinutes ?? 1} min`;
    case 'wake':
      return `${c.at ? new Date(String(c.at)).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : ''}${c.note ? ` · ${c.note}` : ''}`;
    case 'webhook':
      return a.webhookUrl ?? '';
  }
}

const inTab = (a: AutomationDTO, t: Tab) =>
  t === 'watch' ? a.kind === 'watch_mail' || a.kind === 'watch_folder' : a.kind === t;

export default function Automations() {
  const { openThread } = useNav();
  const [list, setList] = useState<AutomationDTO[] | null>(null);
  const [workflows, setWorkflows] = useState<Map<string, string>>(new Map());
  const [tab, setTab] = useState<Tab>('cron');

  const load = useCallback(async () => {
    const [a, w] = await Promise.all([
      api<AutomationDTO[]>('/automations'),
      api<WorkflowDTO[]>('/workflows').catch(() => [] as WorkflowDTO[]),
    ]);
    setList(a);
    setWorkflows(new Map(w.map((x) => [x.id, x.name])));
  }, []);

  useEffect(() => {
    load().catch(() => setList([]));
    // No live events for automations: refresh every 30 s like the web app.
    const t = setInterval(() => load().catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const fail = (e: unknown) => {
    haptic.error();
    Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
  };

  const toggle = async (a: AutomationDTO, enabled: boolean) => {
    haptic.select();
    setList((l) => l?.map((x) => (x.id === a.id ? { ...x, enabled } : x)) ?? l);
    try {
      const r = await api<AutomationDTO>(`/automations/${a.id}/toggle`, { body: {} });
      setList((l) => l?.map((x) => (x.id === a.id ? r : x)) ?? l);
    } catch (e) {
      setList((l) => l?.map((x) => (x.id === a.id ? { ...x, enabled: !enabled } : x)) ?? l);
      fail(e);
    }
  };

  const actionsFor = (a: AutomationDTO): Action[] => {
    const thread =
      a.kind === 'wake'
        ? String((a.config as { threadId?: string }).threadId ?? '')
        : a.target?.type === 'thread'
          ? (a.target.threadId ?? '')
          : '';
    const out: Action[] = [
      {
        label: a.kind === 'wake' ? 'Jetzt wecken' : 'Jetzt ausführen',
        run: () =>
          api(`/automations/${a.id}/run`, { body: {} })
            .then(() => (haptic.success(), load()))
            .catch(fail),
      },
    ];
    if (a.webhookUrl)
      out.push({ label: 'Webhook-Adresse kopieren', run: () => Clipboard.setStringAsync(a.webhookUrl!).then(() => haptic.success()) });
    if (thread) out.push({ label: 'Chat öffnen', run: () => openThread(thread) });
    out.push({
      label: 'Löschen',
      destructive: true,
      run: () => {
        haptic.firm();
        Alert.alert('Automatisierung löschen?', `„${a.name}“ wird gelöscht.`, [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Löschen',
            style: 'destructive',
            onPress: () =>
              api(`/automations/${a.id}`, { method: 'DELETE' })
                .then(() => (haptic.success(), load()))
                .catch(fail),
          },
        ]);
      },
    });
    return out;
  };

  const count = (t: Tab) => (list ?? []).filter((a) => inTab(a, t)).length;
  const shown = (list ?? []).filter((a) => inTab(a, tab));

  return (
    <ListPage onRefresh={load}>
      <Chips
        value={tab}
        onChange={setTab}
        options={[
          { id: 'cron', label: 'Zeitpläne', count: count('cron') },
          { id: 'webhook', label: 'Webhooks', count: count('webhook') },
          { id: 'watch', label: 'Beobachter', count: count('watch') },
          { id: 'wake', label: 'Wake-ups', count: count('wake') },
        ]}
      />
      {!list ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <Placeholder
          icon={tab === 'cron' ? 'calendar.badge.clock' : tab === 'webhook' ? 'link' : tab === 'watch' ? 'eye' : 'alarm'}
          title="Hier ist noch nichts"
          text="Neue Automatisierungen legst du in der Web-Oberfläche an, oder du bittest Bibu im Chat darum."
        />
      ) : (
        <>
          <Group>
            {shown.map((a, i) => (
              <Item
                key={a.id}
                icon={ICON[a.kind]}
                title={a.name}
                status={
                  a.lastError ? (
                    <Status label="Fehler beim letzten Lauf" color={C.red} />
                  ) : a.createdBy === 'agent' ? (
                    <Status label="Von Bibu erstellt" color={C.brand} />
                  ) : undefined
                }
                subtitle={
                  a.target?.type === 'workflow'
                    ? `${describe(a)} · Workflow „${workflows.get(a.target.workflowId) ?? '…'}“`
                    : describe(a)
                }
                meta={`${a.nextRunAt ? `Nächster Lauf ${relTime(a.nextRunAt)} · ` : ''}${a.lastRunAt ? `zuletzt ${relTime(a.lastRunAt)}, ${a.runCount} Läufe` : 'noch nie gelaufen'}`}
                dimmed={!a.enabled}
                last={i === shown.length - 1}
                onPress={() => showActions(a.name, actionsFor(a))}
                trailing={<Switch value={a.enabled} onValueChange={(v) => toggle(a, v)} />}
              />
            ))}
          </Group>
          <Note>Tippe auf eine Automatisierung, um sie sofort auszuführen, den Chat zu öffnen oder sie zu löschen.</Note>
        </>
      )}
    </ListPage>
  );
}
