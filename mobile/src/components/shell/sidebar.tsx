import { router } from 'expo-router';
import { GlassView } from 'expo-glass-effect';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ChatMenu } from '@/components/chat-menu';
import { BotFace, BotStack } from '@/components/bot-face';
import { PressRow } from '@/components/press-row';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { relTime, STATUS } from '@/lib/format';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { BotDTO, ThreadDTO } from '@/lib/types';

function NavItem({
  icon,
  label,
  badge,
  badgeColor,
  onPress,
}: {
  icon: SFSymbol;
  label: string;
  badge?: number;
  badgeColor?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [s.item, pressed && s.pressed]}>
      <SymbolView name={icon} size={21} tintColor={C.label} weight="regular" />
      <Text style={s.itemText}>{label}</Text>
      {!!badge && (
        <View style={[s.badge, badgeColor ? { backgroundColor: badgeColor } : null]}>
          <Text style={s.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function threadActions(
  t: ThreadDTO,
  { upsertThread, removeThread, onRemoved }: { upsertThread: (t: ThreadDTO) => void; removeThread: (id: string) => void; onRemoved?: () => void },
) {
  const patch = async (body: Partial<ThreadDTO>) => {
    try {
      upsertThread(await api<ThreadDTO>(`/threads/${t.id}`, { method: 'PATCH', body }));
    } catch (e) {
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };
  haptic.firm();
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: t.title,
      options: [t.pinned ? 'Loslösen' : 'Anheften', 'Umbenennen', 'Löschen', 'Abbrechen'],
      destructiveButtonIndex: 2,
      cancelButtonIndex: 3,
    },
    (i) => {
      if (i === 0) patch({ pinned: !t.pinned });
      if (i === 1)
        Alert.prompt('Umbenennen', undefined, (v) => v?.trim() && patch({ title: v.trim() }), 'plain-text', t.title);
      if (i === 2)
        Alert.alert('Chat löschen?', `„${t.title}“ und sein Verlauf werden gelöscht.`, [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Löschen',
            style: 'destructive',
            onPress: async () => {
              await api(`/threads/${t.id}`, { method: 'DELETE' }).catch(() => {});
              removeThread(t.id);
              onRemoved?.();
            },
          },
        ]);
    },
  );
}

type Tab = 'bots' | 'threads';
let lastTab: Tab = 'bots';

/** Picks a Bot from an action sheet (for quick chats), the main Bot first. */
export function pickBot(bots: BotDTO[], title: string, onPick: (b: BotDTO) => void) {
  const shown = bots.filter((b) => !b.hidden);
  if (shown.length === 1 && shown[0]) return onPick(shown[0]);
  haptic.tap();
  ActionSheetIOS.showActionSheetWithOptions(
    { title, options: [...shown.map((b) => (b.primary ? `${b.name} (Haupt-Bot)` : b.name)), 'Abbrechen'], cancelButtonIndex: shown.length },
    (i) => {
      const b = shown[i];
      if (b) onPick(b);
    },
  );
}

export function Sidebar({ width }: { width: number }) {
  const insets = useSafeAreaInsets();
  const { me } = useAuth();
  const { threads, bots, unread, approvals } = useData();
  const { current, openThread, newChat } = useNav();
  const [tab, setTabState] = useState<Tab>(lastTab);
  const setTab = (t: Tab) => {
    haptic.select();
    lastTab = t;
    setTabState(t);
  };
  const currentThread = threads.find((t) => t.id === current.id);
  // Follow the open chat: a private chat belongs to Bots, everything else to Threads.
  useEffect(() => {
    if (!currentThread) return;
    const t: Tab = currentThread.kind === 'dm' ? 'bots' : 'threads';
    lastTab = t;
    setTabState(t);
  }, [currentThread?.id, currentThread?.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const visible = threads.filter((t) => !t.parentThreadId);
  const chats = visible.filter((t) => t.kind === 'thread');
  const pinned = chats.filter((t) => t.pinned);
  const others = chats.filter((t) => !t.pinned);
  const quick = visible.filter((t) => t.kind === 'quick');
  const dmOf = new Map<string, ThreadDTO>();
  for (const t of threads) if (t.kind === 'dm' && t.projectId && !dmOf.has(t.projectId)) dmOf.set(t.projectId, t);
  const busy = new Set(threads.filter((t) => t.status === 'running' && t.projectId).map((t) => t.projectId as string));
  const shownBots = bots.filter((b) => !b.hidden);
  const inbox = unread + approvals.length;
  const initial = (me?.user.name || me?.user.email || '?').trim().charAt(0).toUpperCase();

  const openDM = async (b: BotDTO) => {
    haptic.tap();
    const known = dmOf.get(b.id);
    if (known) return openThread(known.id);
    try {
      const t = await api<ThreadDTO>(`/bots/${b.id}/dm`, { body: {} });
      openThread(t.id);
    } catch (e) {
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };

  const botActions = (b: BotDTO) => {
    haptic.firm();
    ActionSheetIOS.showActionSheetWithOptions(
      { title: b.name, message: b.label || undefined, options: ['Privater Chat', 'Schnellchat', 'Neuer Thread mit Bot', 'Bot ansehen', 'Bearbeiten', 'Abbrechen'], cancelButtonIndex: 5 },
      (i) => {
        if (i === 0) openDM(b).catch(() => {});
        if (i === 1) newChat(b.id, undefined, 'quick');
        if (i === 2) newChat(b.id);
        if (i === 3) router.push({ pathname: '/project/[id]', params: { id: b.id } });
        if (i === 4) router.push({ pathname: '/project-form', params: { id: b.id } });
      },
    );
  };

  const chatRow = (t: ThreadDTO) => {
    const st = STATUS[t.status];
    const selected = current.id === t.id;
    const members = t.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is BotDTO => !!b);
    const starter = t.createdByBot ? bots.find((b) => b.id === t.createdByBot) : null;
    const sub = t.topic.trim() || (starter ? `von ${starter.name}` : members.map((m) => m.name).join(', '));
    if (t.kind === 'quick')
      return (
        <ChatMenu key={t.id} thread={t} onOpen={() => openThread(t.id)} onRemoved={() => current.id === t.id && newChat()}>
          <PressRow rowStyle={[s.item, s.quickItem, selected && s.pressed]} pressedStyle={s.pressed}>
            <View>
              <BotFace bot={members[0]} size={22} />
              {st && <View style={[s.dot, { backgroundColor: st.color }]} />}
            </View>
            <Text style={s.quickText} numberOfLines={1}>
              {t.title}
            </Text>
          </PressRow>
        </ChatMenu>
      );
    return (
      <ChatMenu key={t.id} thread={t} onOpen={() => openThread(t.id)} onRemoved={() => current.id === t.id && newChat()}>
        <PressRow rowStyle={[s.item, s.botItem, selected && s.pressed]} pressedStyle={s.pressed}>
          <View style={s.topic}>
            <Text style={s.topicHash}>#</Text>
            <View style={s.topicAv}>
              {members.length > 1 ? <BotStack bots={members} size={15} max={2} /> : <BotFace bot={members[0]} size={16} />}
            </View>
            {st && <View style={[s.dot, { backgroundColor: st.color }]} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.botName} numberOfLines={1}>
              {t.title}
            </Text>
            {!!sub && (
              <Text style={s.botSub} numberOfLines={1}>
                {sub}
              </Text>
            )}
          </View>
          {t.pinned && <SymbolView name="pin.fill" size={12} tintColor={C.tertiary} />}
        </PressRow>
      </ChatMenu>
    );
  };

  const botRow = (b: BotDTO) => {
    const dm = dmOf.get(b.id);
    const selected = !!dm && current.id === dm.id;
    const working = busy.has(b.id);
    const st = dm ? STATUS[dm.status] : undefined;
    return (
      <Pressable
        key={b.id}
        onPress={() => openDM(b).catch(() => {})}
        onLongPress={() => botActions(b)}
        style={({ pressed }) => [s.item, s.botItem, (pressed || selected) && s.pressed]}>
        <View>
          <BotFace bot={b} size={38} />
          {st && <View style={[s.dot, { backgroundColor: st.color }]} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.botName} numberOfLines={1}>
            {b.name}
          </Text>
          <Text style={[s.botSub, working && { color: C.accent }]} numberOfLines={1}>
            {working ? 'arbeitet …' : b.label || (b.primary ? 'Haupt-Bot' : 'Bot')}
          </Text>
        </View>
        {dm && !working && <Text style={s.time}>{relTime(dm.lastActivityAt)}</Text>}
      </Pressable>
    );
  };

  return (
    <View style={[s.root, { width, paddingTop: insets.top + 8 }]}>
      <View style={s.head}>
        <Text style={s.title}>BibuWork</Text>
        <View style={s.headButtons}>
          <Pressable
            accessibilityLabel={inbox ? `Mitteilungen, ${inbox} neu` : 'Mitteilungen'}
            onPress={() => {
              haptic.tap();
              router.push('/inbox');
            }}>
            <GlassView isInteractive style={s.round}>
              <SymbolView name={inbox ? 'bell.badge' : 'bell'} size={20} tintColor={C.label} />
            </GlassView>
            {inbox > 0 && (
              <View style={s.headBadge}>
                <Text style={s.badgeText}>{inbox > 99 ? '99+' : inbox}</Text>
              </View>
            )}
          </Pressable>
          <Pressable
            accessibilityLabel="Suche"
            onPress={() => {
              haptic.tap();
              router.push('/search');
            }}>
            <GlassView isInteractive style={s.round}>
              <SymbolView name="magnifyingglass" size={20} tintColor={C.label} />
            </GlassView>
          </Pressable>
        </View>
      </View>

      <View style={s.tabs}>
        {(['bots', 'threads'] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} style={[s.tab, tab === t && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
            <Text style={[s.tabText, tab === t && s.tabTextOn]}>{t === 'bots' ? 'Bots' : 'Threads'}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>
        {tab === 'bots' ? (
          <>
            {shownBots.map(botRow)}
            <NavItem icon="plus" label="Neuer Bot" onPress={() => router.push('/project-form')} />
          </>
        ) : (
          <>
            <NavItem icon="square.and.pencil" label="Neuer Thread" onPress={() => router.push('/new-chat')} />
            {pinned.length > 0 && <Text style={s.section}>Angeheftet</Text>}
            {pinned.map(chatRow)}
            {others.length > 0 && <Text style={s.section}>Threads</Text>}
            {others.slice(0, 60).map(chatRow)}
            {quick.length > 0 && <Text style={s.section}>Schnellchats</Text>}
            {quick.map(chatRow)}
          </>
        )}
        <Text style={s.section}>Mehr</Text>
        <NavItem icon="point.3.connected.trianglepath.dotted" label="Workflows" onPress={() => router.push('/workflows')} />
        <NavItem icon="clock.arrow.circlepath" label="Automatisierungen" onPress={() => router.push('/automations')} />
        <NavItem icon="puzzlepiece.extension" label="Erweiterungen" onPress={() => router.push('/extensions')} />
      </ScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + 8 }]}>
        <Pressable
          onPress={() => {
            haptic.tap();
            router.push('/account');
          }}>
          <GlassView isInteractive style={s.avatar}>
            <Text style={s.avatarText}>{initial}</Text>
          </GlassView>
        </Pressable>
        <Pressable
          onPress={() => pickBot(bots, 'Schnellchat mit', (b) => newChat(b.id, undefined, 'quick'))}
          onLongPress={() => {
            const main = bots.find((b) => b.primary);
            if (main) newChat(main.id, undefined, 'quick');
          }}
          style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.85 }]}>
          <SymbolView name="sparkles" size={17} tintColor={C.background} weight="semibold" />
          <Text style={s.newText}>Schnellchat</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: C.background },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 10 },
  title: { fontSize: 30, fontWeight: '700', color: C.label, letterSpacing: -0.5 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  headButtons: { flexDirection: 'row', gap: 10 },
  headBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: C.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 14,
    marginHorizontal: 6,
    paddingVertical: 13,
    borderRadius: 14,
    borderCurve: 'continuous',
  },
  pressed: { backgroundColor: C.fill },
  itemText: { flex: 1, fontSize: 18, fontWeight: '500', color: C.label },
  botItem: { paddingVertical: 9, gap: 14 },
  quickItem: { paddingVertical: 9 },
  quickText: { flex: 1, fontSize: 16, color: C.secondary },
  topic: { width: 38, height: 38, borderRadius: 11, borderCurve: 'continuous', backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' },
  topicHash: { fontSize: 19, fontWeight: '800', color: C.secondary },
  topicAv: { position: 'absolute', right: -5, bottom: -5, borderRadius: 12, backgroundColor: C.background, padding: 1.5 },
  botName: { fontSize: 17, fontWeight: '600', color: C.label },
  botSub: { fontSize: 14, color: C.secondary, marginTop: 1 },
  time: { fontSize: 13, color: C.tertiary },
  tabs: { flexDirection: 'row', marginHorizontal: 16, marginBottom: 8, padding: 3, borderRadius: 13, borderCurve: 'continuous', backgroundColor: C.fill },
  tab: { flex: 1, height: 34, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: C.background, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  tabText: { fontSize: 15, fontWeight: '500', color: C.secondary },
  tabTextOn: { color: C.label, fontWeight: '600' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  dot: { position: 'absolute', right: -3, top: -2, width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: C.background },
  section: { fontSize: 15, fontWeight: '500', color: C.secondary, paddingHorizontal: 20, marginTop: 20, marginBottom: 4 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  avatar: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 19, fontWeight: '600', color: C.label },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    paddingHorizontal: 24,
    borderRadius: 27,
    backgroundColor: C.label,
  },
  newText: { fontSize: 17, fontWeight: '600', color: C.background },
});
