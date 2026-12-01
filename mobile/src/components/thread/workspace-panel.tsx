import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, authHeaders, fileUrl, subscribe } from '@/lib/api';
import { useData } from '@/lib/data';
import { openFile, openWorkspaceFile } from '@/lib/files';
import { bytes, relTime, usd } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { C, MONO } from '@/lib/theme';
import type {
  BoxStatus,
  CheckpointDTO,
  JobDTO,
  MessageDTO,
  ThreadDetail,
  ThreadEvent,
  TerminalLine,
  WorkspaceEntry,
} from '@/lib/types';

// The right-hand panel of a chat, like the web app's thread panel: files of the box, the terminal,
// the agent's browser and the job's checkpoints. Swipe left in a chat to open it. It starts with an
// overview; views open as tabs that can be closed again.

type Tab = 'files' | 'terminal' | 'screen' | 'browser' | 'job';
type Browser = { url: string; title: string; fileId: string | null } | null;

const VIEWS: Record<Tab, { title: string; icon: Parameters<typeof SymbolView>[0]['name']; text: string }> = {
  files: { title: 'Dateien', icon: 'folder', text: 'Dateien des Chats ansehen und hochladen' },
  terminal: { title: 'Konsole', icon: 'terminal', text: 'Die Shell der VM des Bots: mitlesen und selbst Befehle ausführen' },
  screen: { title: 'Bildschirm', icon: 'display', text: 'Der Desktop der VM, wenn der Bot einen Bildschirm hat' },
  browser: { title: 'Browser', icon: 'safari', text: 'Was Bibu gerade im Browser sieht' },
  job: { title: 'Prüfpunkte', icon: 'checklist', text: 'Schritte, Kosten und Prüfpunkte' },
};

const JOB_LABEL: Record<JobDTO['status'], string> = {
  queued: 'Wartet',
  running: 'Läuft',
  paused: 'Pausiert',
  waiting: 'Wartet auf Freigabe',
  cancelled: 'Abgebrochen',
  done: 'Fertig',
  failed: 'Fehlgeschlagen',
};

function lastBrowser(messages: MessageDTO[]): Browser {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]!.parts;
    for (let j = parts.length - 1; j >= 0; j--) {
      const p = parts[j]!;
      if (p.type === 'tool-call' && p.preview?.kind === 'browser')
        return { url: p.preview.url, title: p.preview.title, fileId: p.preview.fileId };
    }
  }
  return null;
}

function Idle({ icon, title, text }: { icon: Parameters<typeof SymbolView>[0]['name']; title: string; text: string }) {
  return (
    <View style={s.idle}>
      <SymbolView name={icon} size={34} tintColor={C.tertiary} />
      <Text style={s.idleTitle}>{title}</Text>
      <Text style={s.idleText}>{text}</Text>
    </View>
  );
}

export function WorkspacePanel({ threadId, width }: { threadId: string; width: number }) {
  const insets = useSafeAreaInsets();
  // Like the web panel: nothing open at first, an overview opens views as tabs.
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [tab, setTab] = useState<Tab | null>(null);
  const openTab = (t: Tab) => {
    haptic.select();
    setTabs((l) => (l.includes(t) ? l : [...l, t]));
    setTab(t);
  };
  const closeTab = (t: Tab) => {
    haptic.soft();
    const left = tabs.filter((x) => x !== t);
    setTabs(left);
    if (tab === t) setTab(left[left.length - 1] ?? null);
  };
  const [entries, setEntries] = useState<WorkspaceEntry[] | null>(null);
  const [lines, setLines] = useState<TerminalLine[]>([]);
  const [box, setBox] = useState<'running' | 'starting' | 'stopped'>('stopped');
  const [job, setJob] = useState<JobDTO | null>(null);
  const [checkpoints, setCheckpoints] = useState<CheckpointDTO[]>([]);
  const [browser, setBrowser] = useState<Browser>(null);
  const [uploading, setUploading] = useState(false);
  const [cmd, setCmd] = useState('');
  const [running, setRunning] = useState(false);
  const [screen, setScreen] = useState<{ active: boolean; frame: string | null }>({ active: false, frame: null });
  const [screenError, setScreenError] = useState<string | null>(null);
  const { threads, bots } = useData();
  const home = bots.find((b) => b.id === threads.find((t) => t.id === threadId)?.projectId) ?? null;
  const termRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const loadFiles = useCallback(
    () =>
      api<WorkspaceEntry[]>(`/threads/${threadId}/workspace`)
        .then(setEntries)
        .catch(() => setEntries([])),
    [threadId],
  );

  const loadAll = useCallback(async () => {
    loadFiles();
    api<TerminalLine[]>(`/threads/${threadId}/terminal`)
      .then(setLines)
      .catch(() => {});
    api<BoxStatus>(`/threads/${threadId}/box`)
      .then((b) => setBox(b.running ? 'running' : 'stopped'))
      .catch(() => {});
    api<ThreadDetail>(`/threads/${threadId}`)
      .then((d) => {
        setJob(d.job);
        setCheckpoints(d.checkpoints ?? []);
        setBrowser((prev) => prev ?? lastBrowser(d.messages));
      })
      .catch(() => {});
  }, [threadId, loadFiles]);

  useEffect(
    () =>
      subscribe<ThreadEvent>(
        `/threads/${threadId}/events`,
        (e) => {
          const ev = e as Record<string, unknown> & { type: string };
          switch (ev.type) {
            case 'terminal':
              setLines((prev) => [...prev, ev as unknown as TerminalLine].slice(-2000));
              break;
            case 'screen.frame':
              setScreen((sc) => ({ ...sc, frame: String(ev.data ?? '') }));
              break;
            case 'screen.state':
              setScreen((sc) => ({ ...sc, active: Boolean(ev.active) }));
              break;
            case 'box.status':
              setBox(ev.status as 'running' | 'starting' | 'stopped');
              break;
            case 'files.changed':
              loadFiles();
              break;
            case 'job.updated':
              setJob(ev.job as JobDTO);
              break;
            case 'checkpoint':
              setCheckpoints((prev) => [...prev, ev.checkpoint as CheckpointDTO]);
              break;
            case 'browser':
              setBrowser({ url: String(ev.url ?? ''), title: String(ev.title ?? ''), fileId: (ev.screenshotFileId as string | null) ?? null });
              break;
          }
        },
        () => {
          loadAll();
        },
      ),
    [threadId, loadAll, loadFiles],
  );

  const upload = async () => {
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (r.canceled) return;
    setUploading(true);
    try {
      const form = new FormData();
      for (const a of r.assets)
        form.append('file', { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' } as unknown as Blob);
      await api(`/threads/${threadId}/uploads`, { form });
      haptic.success();
      await loadFiles();
    } catch (e) {
      haptic.error();
      Alert.alert('Hochladen fehlgeschlagen', e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  };

  const runCommand = async () => {
    const c = cmd.trim();
    if (!c || running) return;
    haptic.tap();
    setRunning(true);
    setCmd('');
    try {
      await api(`/threads/${threadId}/console`, { body: { command: c } });
    } catch (e) {
      Alert.alert('Befehl fehlgeschlagen', e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const toggleScreen = async () => {
    haptic.tap();
    try {
      setScreenError(null);
      await api(`/threads/${threadId}/screen/${screen.active ? 'stop' : 'start'}`, { body: {} });
    } catch (e) {
      setScreenError(e instanceof Error ? e.message : String(e));
    }
  };

  const stopBox = () =>
    Alert.alert('Box stoppen?', 'Laufende Befehle werden beendet. Die Dateien bleiben erhalten.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Stoppen',
        style: 'destructive',
        onPress: () => {
          haptic.firm();
          api(`/threads/${threadId}/box/stop`, { body: {} }).catch(() => {});
        },
      },
    ]);

  const fileCount = entries?.filter((e) => e.type === 'file').length ?? 0;
  const live = (t: Tab) => (t === 'terminal' ? box === 'running' : t === 'screen' ? screen.active : t === 'browser' ? Boolean(browser) : t === 'job' ? job?.status === 'running' : false);
  const status = (t: Tab) =>
    t === 'files'
      ? entries === null ? 'Lädt …' : `${fileCount} ${fileCount === 1 ? 'Datei' : 'Dateien'}`
      : t === 'terminal'
        ? box === 'running' ? 'VM läuft' : box === 'starting' ? 'VM startet' : 'VM pausiert'
        : t === 'screen'
          ? !home?.screen ? 'Kein Bildschirm' : screen.active ? 'Wird übertragen' : 'Bereit'
        : t === 'browser'
          ? browser ? browser.title || browser.url : 'Kein Browser aktiv'
          : job ? `${JOB_LABEL[job.status]} · Schritt ${job.step}` : 'Noch kein Job';

  return (
    <View style={[s.root, { width, paddingTop: insets.top + 10 }]}>
      <View style={s.head}>
        <Text style={s.title}>Arbeitsbereich</Text>
        <View style={s.boxState}>
          <View style={[s.dot, { backgroundColor: box === 'running' ? C.green : box === 'starting' ? C.orange : C.tertiary }]} />
          <Text style={s.boxText}>{box === 'running' ? 'Box läuft' : box === 'starting' ? 'Box startet' : 'Box gestoppt'}</Text>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabsScroll} contentContainerStyle={s.tabs}>
        {tabs.map((t) => {
          const v = VIEWS[t];
          const on = t === tab;
          return (
            <Pressable key={t} onPress={() => {
                haptic.select();
                setTab(t);
              }} style={[s.tab, on && s.tabOn]}>
              <SymbolView name={v.icon} size={14} tintColor={on ? C.accent : C.secondary} />
              <Text style={[s.tabText, on && { color: C.label }]}>{v.title}</Text>
              {live(t) && <View style={s.live} />}
              <Pressable hitSlop={8} onPress={() => closeTab(t)} accessibilityLabel={`${v.title} schließen`}>
                <SymbolView name="xmark" size={10} tintColor={C.tertiary} weight="bold" />
              </Pressable>
            </Pressable>
          );
        })}
        <Pressable onPress={() => {
            haptic.select();
            setTab(null);
          }} style={[s.tabAdd, tab === null && s.tabOn]} accessibilityLabel="Übersicht">
          <SymbolView name="plus" size={14} tintColor={C.label} weight="semibold" />
        </Pressable>
      </ScrollView>

      {tab === null && (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 30 }]}>
          <View style={s.grid}>
            {(Object.keys(VIEWS) as Tab[]).map((t) => {
              const v = VIEWS[t];
              return (
                <Pressable key={t} onPress={() => openTab(t)} style={({ pressed }) => [s.tile, tabs.includes(t) && s.tileOpen, pressed && { opacity: 0.8 }]}>
                  <View style={s.tileIcon}>
                    <SymbolView name={v.icon} size={18} tintColor={C.accent} />
                  </View>
                  <View style={s.tileHead}>
                    <Text style={s.tileTitle}>{v.title}</Text>
                    {live(t) && <View style={s.live} />}
                  </View>
                  <Text style={s.tileText}>{v.text}</Text>
                  <Text style={s.tileStatus} numberOfLines={1}>
                    {status(t)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      )}

      {tab === 'files' && (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 30 }]}>
          <Pressable onPress={upload} disabled={uploading} style={({ pressed }) => [s.action, pressed && { opacity: 0.7 }]}>
            {uploading ? <ActivityIndicator /> : <SymbolView name="square.and.arrow.up" size={16} tintColor={C.accent} />}
            <Text style={s.actionText}>Dateien hochladen</Text>
          </Pressable>
          {entries === null ? (
            <ActivityIndicator style={{ marginTop: 30 }} />
          ) : entries.length === 0 ? (
            <Idle icon="folder" title="Noch keine Dateien" text="Dateien, die du hochlädst oder Bibu erstellt, erscheinen hier." />
          ) : (
            <View style={s.group}>
              {entries.map((e, i) => {
                const depth = e.path.split('/').length - 1;
                const last = i === entries.length - 1;
                return (
                  <Pressable
                    key={e.path}
                    disabled={e.type === 'dir'}
                    onPress={() => {
                      haptic.tap();
                      openWorkspaceFile(threadId, e.path);
                    }}
                    style={({ pressed }) => [s.fileRow, { paddingLeft: 12 + depth * 16 }, pressed && { backgroundColor: C.fillStrong }]}>
                    <SymbolView name={e.type === 'dir' ? 'folder.fill' : 'doc'} size={16} tintColor={e.type === 'dir' ? C.accent : C.secondary} />
                    <View style={[s.fileMain, !last && s.divider]}>
                      <Text style={[s.fileName, e.type === 'dir' && { fontWeight: '600' }]} numberOfLines={1}>
                        {e.name}
                      </Text>
                      {e.type === 'file' && <Text style={s.fileSize}>{bytes(e.size)}</Text>}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      {tab === 'terminal' && (
        <View style={[s.body, { flex: 1, paddingBottom: insets.bottom + 16 }]}>
          <ScrollView
            ref={termRef}
            style={s.term}
            contentContainerStyle={{ padding: 12 }}
            onContentSizeChange={() => termRef.current?.scrollToEnd({ animated: false })}>
            {lines.length === 0 ? (
              <Text style={[s.termText, { color: '#8E8E93' }]}>Noch keine Ausgabe. Shell Befehle erscheinen hier live.</Text>
            ) : (
              <Text style={s.termText} selectable>
                {lines.map((l, i) => (
                  <Text key={i} style={l.stream === 'cmd' ? s.cmd : l.stream === 'stderr' ? s.err : undefined}>
                    {l.stream === 'cmd' ? `$ ${l.data.replace(/^\$\s*/, '')}` : l.data}
                    {l.data.endsWith('\n') ? '' : '\n'}
                  </Text>
                ))}
              </Text>
            )}
          </ScrollView>
          <View style={s.consoleIn}>
            <Text style={s.prompt}>$</Text>
            <TextInput
              value={cmd}
              onChangeText={setCmd}
              onSubmitEditing={() => void runCommand()}
              placeholder={running ? 'läuft …' : 'Befehl in der VM, zum Beispiel ls -la'}
              placeholderTextColor="#8E8E93"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="send"
              style={s.consoleInput}
            />
            {running ? <ActivityIndicator /> : (
              <Pressable onPress={() => void runCommand()} hitSlop={8} disabled={!cmd.trim()}>
                <SymbolView name="arrow.up.circle.fill" size={26} tintColor={cmd.trim() ? C.accent : C.tertiary} />
              </Pressable>
            )}
          </View>
        </View>
      )}

      {tab === 'screen' && (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 30, gap: 12 }]}>
          {!home?.screen ? (
            <Idle icon="display" title="Kein Bildschirm" text="Dieser Bot hat keinen Desktop in seiner VM. Du kannst ihn in den Einstellungen des Bots einschalten." />
          ) : (
            <>
              {screen.frame ? (
                <Image source={{ uri: `data:image/jpeg;base64,${screen.frame}` }} style={s.screenImg} contentFit="contain" />
              ) : (
                <Idle icon="display" title={screen.active ? 'Bild kommt gleich' : 'Nicht übertragen'} text="Der Desktop der VM erscheint hier." />
              )}
              <Pressable onPress={() => void toggleScreen()} style={({ pressed }) => [s.action, pressed && { opacity: 0.7 }]}>
                <SymbolView name={screen.active ? 'stop.circle' : 'play.circle'} size={16} tintColor={C.accent} />
                <Text style={[s.actionText, { color: C.accent }]}>{screen.active ? 'Übertragung beenden' : 'Bildschirm ansehen'}</Text>
              </Pressable>
              {screenError && <Text style={{ color: C.red }}>{screenError}</Text>}
            </>
          )}
        </ScrollView>
      )}

      {tab === 'browser' && (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 30 }]}>
          {!browser ? (
            <Idle icon="safari" title="Kein Browser aktiv" text="In den Stufen Browser und Voll öffnet Bibu hier Webseiten in einer eigenen Sitzung." />
          ) : (
            <View style={s.browser}>
              <View style={s.urlBar}>
                <SymbolView name="lock.fill" size={11} tintColor={C.tertiary} />
                <Text style={s.url} numberOfLines={1}>
                  {browser.url}
                </Text>
              </View>
              {browser.fileId ? (
                <Pressable
                  onPress={() => {
                    haptic.tap();
                    openFile(browser.fileId!, 'browser.png');
                  }}>
                  <Image
                    source={{ uri: fileUrl(browser.fileId), headers: authHeaders() }}
                    style={s.shot}
                    contentFit="contain"
                    transition={150}
                  />
                </Pressable>
              ) : (
                <View style={[s.shot, s.shotEmpty]}>
                  <Text style={s.idleText}>{browser.title || 'Lädt …'}</Text>
                </View>
              )}
              {!!browser.title && <Text style={s.browserTitle}>{browser.title}</Text>}
            </View>
          )}
        </ScrollView>
      )}

      {tab === 'job' && (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 30 }]}>
          {!job ? (
            <Idle icon="checklist" title="Noch kein Job" text="Jede Aufgabe läuft als Job in Schritten mit Prüfpunkten." />
          ) : (
            <>
              <View style={s.group}>
                {[
                  ['Status', JOB_LABEL[job.status]],
                  ['Schritte', `${job.step} von ${job.maxSteps}`],
                  ['Kosten', usd(job.costUsd)],
                  ['Tokens', (job.inputTokens + job.outputTokens).toLocaleString('de-DE')],
                  ...(job.pauseReason ? [['Grund', job.pauseReason]] : []),
                  ...(job.error ? [['Fehler', job.error]] : []),
                ].map(([k, v], i, arr) => (
                  <View key={k} style={[s.kv, i < arr.length - 1 && s.divider]}>
                    <Text style={s.k}>{k}</Text>
                    <Text style={[s.v, k === 'Fehler' && { color: C.red }]}>{v}</Text>
                  </View>
                ))}
              </View>
              <Text style={s.section}>Prüfpunkte</Text>
              {checkpoints.length === 0 ? (
                <Text style={s.idleText}>Noch keine Prüfpunkte.</Text>
              ) : (
                <View style={s.group}>
                  {checkpoints.map((c, i) => (
                    <View key={c.id} style={[s.cp, i < checkpoints.length - 1 && s.divider]}>
                      <Text style={s.cpStep}>{c.step}</Text>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.cpText}>{c.summary}</Text>
                        <Text style={s.fileSize}>
                          {usd(c.costUsd)} · {relTime(c.createdAt)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  consoleIn: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingLeft: 12, paddingRight: 6, height: 46, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#1C1C1E' },
  prompt: { fontFamily: 'Menlo', fontSize: 15, fontWeight: '700', color: '#0A84FF' },
  consoleInput: { flex: 1, fontFamily: 'Menlo', fontSize: 14, color: '#F2F2F7' },
  screenImg: { width: '100%', aspectRatio: 16 / 10, borderRadius: 12, backgroundColor: '#000' },
  root: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: C.background, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  title: { fontSize: 28, fontWeight: '700', color: C.label, letterSpacing: -0.4 },
  boxState: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  boxText: { fontSize: 13, color: C.secondary },
  body: { paddingHorizontal: 16, gap: 10 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: C.cell,
    alignSelf: 'flex-start',
  },
  actionText: { fontSize: 15, fontWeight: '600', color: C.accent },
  group: { backgroundColor: C.cell, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden' },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fileMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, paddingRight: 14 },
  fileName: { flex: 1, fontSize: 15, color: C.label },
  fileSize: { fontSize: 12.5, color: C.tertiary },
  term: { flex: 1, backgroundColor: '#0B0B0F', borderRadius: 18, borderCurve: 'continuous' },
  termText: { fontFamily: MONO, fontSize: 11.5, lineHeight: 16, color: '#E5E5EA' },
  cmd: { color: '#64D2FF', fontWeight: '600' },
  err: { color: '#FF6961' },
  browser: { gap: 8 },
  urlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: C.cell,
  },
  url: { flex: 1, fontSize: 13, color: C.secondary },
  shot: { width: '100%', aspectRatio: 10 / 16, borderRadius: 16, backgroundColor: C.fill },
  shotEmpty: { alignItems: 'center', justifyContent: 'center' },
  browserTitle: { fontSize: 14, color: C.secondary, marginHorizontal: 4 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  k: { fontSize: 15, color: C.secondary },
  v: { flexShrink: 1, fontSize: 15, color: C.label, textAlign: 'right' },
  section: { fontSize: 15, fontWeight: '600', color: C.secondary, marginLeft: 4, marginTop: 6 },
  cp: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  cpStep: {
    width: 22,
    height: 22,
    borderRadius: 11,
    overflow: 'hidden',
    textAlign: 'center',
    lineHeight: 22,
    fontSize: 11.5,
    fontWeight: '700',
    color: C.secondary,
    backgroundColor: C.fill,
  },
  cpText: { fontSize: 14.5, color: C.label, lineHeight: 19 },
  idle: { alignItems: 'center', gap: 8, paddingVertical: 50, paddingHorizontal: 24 },
  idleTitle: { fontSize: 17, fontWeight: '600', color: C.label },
  idleText: { fontSize: 14, color: C.secondary, textAlign: 'center', lineHeight: 19 },
  tabsScroll: { flexGrow: 0 },
  tabs: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 36, paddingLeft: 12, paddingRight: 12, borderRadius: 18, backgroundColor: C.fill },
  tabOn: { backgroundColor: C.cell, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  tabText: { fontSize: 14, fontWeight: '600', color: C.secondary },
  tabAdd: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.fill },
  live: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.green },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', padding: 14, gap: 4 },
  tileOpen: { borderWidth: 1, borderColor: '#0A84FF55' },
  tileIcon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0A84FF22', marginBottom: 6 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tileTitle: { fontSize: 16, fontWeight: '700', color: C.label },
  tileText: { fontSize: 13, lineHeight: 17, color: C.secondary },
  tileStatus: { fontSize: 12, color: C.tertiary, marginTop: 6 },
});
