import * as WebBrowser from 'expo-web-browser';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, TextInput, View } from 'react-native';

import {
  Chips,
  Group,
  Header,
  Item,
  ListPage,
  Note,
  PillButton,
  Placeholder,
  showActions,
  Spinner,
  Status,
  type Action,
} from '@/components/list';
import { api, ApiError } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';
import type { McpServerDTO, McpTestResult, PluginDTO, SkillDTO, SkillSearchHit } from '@/lib/types';

type Tab = 'skills' | 'discover' | 'mcp' | 'plugins';

function fail(e: unknown) {
  haptic.error();
  Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
}

function confirmRemove(name: string, run: () => Promise<unknown>) {
  haptic.firm();
  Alert.alert(`„${name}“ entfernen?`, undefined, [
    { text: 'Abbrechen', style: 'cancel' },
    { text: 'Entfernen', style: 'destructive', onPress: () => run().then(() => haptic.success()).catch(fail) },
  ]);
}

/** Switches at once and rolls back if the server refuses. */
function optimistic<T extends { id: string; enabled: boolean }>(set: (fn: (l: T[] | null) => T[] | null) => void) {
  return async (item: T, enabled: boolean, save: () => Promise<unknown>) => {
    haptic.select();
    set((l) => l?.map((x) => (x.id === item.id ? { ...x, enabled } : x)) ?? l);
    try {
      await save();
    } catch (e) {
      set((l) => l?.map((x) => (x.id === item.id ? { ...x, enabled: !enabled } : x)) ?? l);
      fail(e);
    }
  };
}

export default function Extensions() {
  const [tab, setTab] = useState<Tab>('skills');
  const [skills, setSkills] = useState<SkillDTO[] | null>(null);
  const [mcp, setMcp] = useState<McpServerDTO[] | null>(null);
  const [plugins, setPlugins] = useState<PluginDTO[] | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SkillSearchHit[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const seq = useRef(0);

  const loadSkills = useCallback(async () => setSkills(await api<SkillDTO[]>('/skills')), []);
  const loadMcp = useCallback(async () => setMcp(await api<McpServerDTO[]>('/mcp')), []);
  const loadPlugins = useCallback(async () => setPlugins(await api<PluginDTO[]>('/plugins')), []);

  useEffect(() => {
    loadSkills().catch(() => setSkills([]));
    loadMcp().catch(() => setMcp([]));
    loadPlugins().catch(() => setPlugins([]));
  }, [loadSkills, loadMcp, loadPlugins]);

  // Search skills.sh while typing.
  useEffect(() => {
    if (tab !== 'discover') return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await api<SkillSearchHit[]>(`/skills/browse?q=${encodeURIComponent(q.trim())}`);
        if (n !== seq.current) return;
        setHits(r);
        const missing = r.filter((h) => h.description === null).map((h) => h.id);
        if (missing.length) {
          const d = await api<Record<string, string | null>>('/skills/browse/descriptions', { body: { ids: missing } });
          if (n === seq.current) setHits((prev) => prev?.map((h) => (h.description === null ? { ...h, description: d[h.id] ?? '' } : h)) ?? prev);
        }
      } catch {
        if (n === seq.current) setHits([]);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q, tab]);

  const toggleSkill = optimistic<SkillDTO>(setSkills);
  const toggleMcp = optimistic<McpServerDTO>(setMcp);
  const togglePlugin = optimistic<PluginDTO>(setPlugins);

  const install = async (h: SkillSearchHit, confirm = false): Promise<void> => {
    setBusy(h.id);
    try {
      await api('/skills/install', { body: { id: h.id, confirm } });
      haptic.success();
      await loadSkills();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428)
        Alert.alert('Installation bestätigen', `„${h.name}“ installieren? Der Skill gibt dem Agenten neue Anweisungen.`, [
          { text: 'Abbrechen', style: 'cancel' },
          { text: 'Installieren', onPress: () => install(h, true) },
        ]);
      else fail(e);
    } finally {
      setBusy(null);
    }
  };

  const testMcp = async (m: McpServerDTO) => {
    setBusy(m.id);
    try {
      const r = await api<McpTestResult>(`/mcp/${m.id}/test`, { body: {} });
      if (r.authUrl) {
        haptic.warning();
        Alert.alert('Anmeldung nötig', `„${m.name}“ braucht eine Anmeldung beim Anbieter. Das geht im Moment nur in der Web-Oberfläche.`);
      } else if (r.ok) {
        haptic.success();
        Alert.alert('Verbunden', `${r.tools.length} Werkzeuge verfügbar.`);
      } else {
        haptic.error();
        Alert.alert('Test fehlgeschlagen', r.error ?? 'Unbekannter Fehler');
      }
      await loadMcp();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const installed = new Set((skills ?? []).map((x) => x.sourceRef));

  return (
    <ListPage onRefresh={() => Promise.all([loadSkills(), loadMcp(), loadPlugins()])}>
      <Chips
        value={tab}
        onChange={setTab}
        options={[
          { id: 'skills', label: 'Skills', count: skills?.length },
          { id: 'discover', label: 'Entdecken' },
          { id: 'mcp', label: 'MCP Server', count: mcp?.length },
          { id: 'plugins', label: 'Plugins', count: plugins?.length },
        ]}
      />

      {tab === 'skills' &&
        (!skills ? (
          <Spinner />
        ) : skills.length === 0 ? (
          <Placeholder icon="wand.and.stars" title="Noch keine Skills" text="Unter „Entdecken“ findest du Skills von skills.sh." />
        ) : (
          <>
            <Group>
              {skills.map((sk, i) => {
                const actions: Action[] = [];
                if (sk.source !== 'custom')
                  actions.push({
                    label: 'Von der Quelle aktualisieren',
                    run: () =>
                      api(`/skills/${sk.id}/refresh`, { body: {} })
                        .then(() => (haptic.success(), loadSkills()))
                        .catch(fail),
                  });
                if (sk.sourceRef)
                  actions.push({
                    label: 'Quelle öffnen',
                    run: () =>
                      WebBrowser.openBrowserAsync(
                        sk.source === 'skills.sh' ? `https://skills.sh/${sk.sourceRef}` : `https://github.com/${sk.sourceRef}`,
                      ),
                  });
                actions.push({
                  label: 'Entfernen',
                  destructive: true,
                  run: () => confirmRemove(sk.name, () => api(`/skills/${sk.id}`, { method: 'DELETE' }).then(loadSkills)),
                });
                return (
                  <Item
                    key={sk.id}
                    icon="wand.and.stars"
                    title={sk.name}
                    subtitle={sk.description}
                    meta={sk.source === 'custom' ? 'Eigener Skill' : sk.sourceRef}
                    dimmed={!sk.enabled}
                    last={i === skills.length - 1}
                    onPress={() => showActions(sk.name, actions)}
                    trailing={
                      <Switch
                        value={sk.enabled}
                        onValueChange={(v) => toggleSkill(sk, v, () => api(`/skills/${sk.id}`, { method: 'PATCH', body: { enabled: v } }))}
                      />
                    }
                  />
                );
              })}
            </Group>
            <Note>Tippe auf einen Skill für weitere Aktionen.</Note>
          </>
        ))}

      {tab === 'discover' && (
        <>
          <View style={s.search}>
            <SymbolView name="magnifyingglass" size={16} tintColor={C.tertiary} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Skills auf skills.sh suchen"
              placeholderTextColor={C.tertiary}
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
              returnKeyType="search"
              style={s.searchInput}
            />
          </View>
          <Header title={q.trim() ? 'Treffer' : 'Beliebt'} />
          {!hits ? (
            <Spinner />
          ) : hits.length === 0 ? (
            <Placeholder icon="magnifyingglass" title="Nichts gefunden" />
          ) : (
            <Group>
              {hits.map((h, i) => (
                <Item
                  key={h.id}
                  icon="wand.and.stars"
                  title={h.name}
                  subtitle={h.description === null ? '…' : h.description}
                  meta={`${h.installs.toLocaleString('de-DE')} Installationen · ${h.source}`}
                  last={i === hits.length - 1}
                  trailing={
                    installed.has(h.id) ? (
                      <SymbolView name="checkmark.circle.fill" size={22} tintColor={C.green} />
                    ) : h.installable ? (
                      <PillButton label="Laden" busy={busy === h.id} onPress={() => install(h)} />
                    ) : undefined
                  }
                />
              ))}
            </Group>
          )}
        </>
      )}

      {tab === 'mcp' &&
        (!mcp ? (
          <Spinner />
        ) : mcp.length === 0 ? (
          <Placeholder icon="puzzlepiece.extension" title="Keine MCP Server" text="Server verbindest du in der Web-Oberfläche unter Erweiterungen." />
        ) : (
          <>
            <Group>
              {mcp.map((m, i) => (
                <Item
                  key={m.id}
                  icon="puzzlepiece.extension"
                  title={m.name}
                  status={
                    m.lastError ? (
                      <Status label="Fehler" color={C.red} />
                    ) : m.auth === 'needed' ? (
                      <Status label="Anmeldung nötig" color={C.orange} />
                    ) : m.auth === 'connected' ? (
                      <Status label="Angemeldet" color={C.green} />
                    ) : undefined
                  }
                  subtitle={m.lastError ?? m.url}
                  meta={`${m.toolCount} ${m.toolCount === 1 ? 'Werkzeug' : 'Werkzeuge'}${m.registryName ? ' · aus der Registry' : ''}`}
                  dimmed={!m.enabled}
                  last={i === mcp.length - 1}
                  onPress={() =>
                    showActions(m.name, [
                      { label: m.auth === 'needed' ? 'Anmelden oder testen' : 'Verbindung testen', run: () => testMcp(m) },
                      ...(m.auth === 'connected'
                        ? [
                            {
                              label: 'Abmelden',
                              run: () =>
                                api(`/mcp/${m.id}/signout`, { body: {} })
                                  .then(() => (haptic.success(), loadMcp()))
                                  .catch(fail),
                            },
                          ]
                        : []),
                      {
                        label: 'Entfernen',
                        destructive: true,
                        run: () => confirmRemove(m.name, () => api(`/mcp/${m.id}`, { method: 'DELETE' }).then(loadMcp)),
                      },
                    ])
                  }
                  trailing={
                    busy === m.id ? (
                      <ActivityIndicator />
                    ) : (
                      <Switch
                        value={m.enabled}
                        onValueChange={(v) => toggleMcp(m, v, () => api(`/mcp/${m.id}`, { method: 'PATCH', body: { enabled: v } }))}
                      />
                    )
                  }
                />
              ))}
            </Group>
            <Note>Neue Server verbindest du in der Web-Oberfläche. Tippe auf einen Server zum Testen oder Entfernen.</Note>
          </>
        ))}

      {tab === 'plugins' &&
        (!plugins ? (
          <Spinner />
        ) : plugins.length === 0 ? (
          <Placeholder icon="shippingbox" title="Keine Plugins" text="Plugins lädst du in der Web-Oberfläche als ZIP hoch." />
        ) : (
          <Group>
            {plugins.map((p, i) => (
              <Item
                key={p.id}
                icon="shippingbox"
                title={p.name}
                subtitle={p.description}
                meta={`Version ${p.version} · ${p.tools.length} ${p.tools.length === 1 ? 'Werkzeug' : 'Werkzeuge'}`}
                dimmed={!p.enabled}
                last={i === plugins.length - 1}
                onPress={() =>
                  showActions(p.name, [
                    {
                      label: 'Entfernen',
                      destructive: true,
                      run: () => confirmRemove(p.name, () => api(`/plugins/${p.id}`, { method: 'DELETE' }).then(loadPlugins)),
                    },
                  ])
                }
                trailing={
                  <Switch
                    value={p.enabled}
                    onValueChange={(v) => togglePlugin(p, v, () => api(`/plugins/${p.id}`, { method: 'PATCH', body: { enabled: v } }))}
                  />
                }
              />
            ))}
          </Group>
        ))}
    </ListPage>
  );
}

const s = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: C.cell,
  },
  searchInput: { flex: 1, fontSize: 16, color: C.label },
});
