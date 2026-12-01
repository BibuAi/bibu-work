import { router } from 'expo-router';
import { GlassView } from 'expo-glass-effect';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ChatMenu } from '@/components/chat-menu';
import { BotFace, BotStack } from '@/components/bot-face';
import { PressRow } from '@/components/press-row';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { relTime } from '@/lib/format';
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

/** One entry of the list: the private chat with a Bot (maybe not opened yet) or a chat. */
type Entry = { key: string; kind: 'dm'; bot: BotDTO; t: ThreadDTO | null } | { key: string; kind: 'chat'; t: ThreadDTO; members: BotDTO[] };

// The sidebar is one list like a messenger: the private chat with every Bot and the chats about
// topics, mixed and sorted by their newest message.
export function Sidebar({ width }: { width: number }) {
  const insets = useSafeAreaInsets();
  const { me } = useAuth();
  const { threads, bots, unread, approvals } = useData();
  const { current, openThread, newChat } = useNav();

  const dms = new Map<string, ThreadDTO>();
  for (const t of threads) if (t.kind === 'dm' && t.projectId && !dms.has(t.projectId)) dms.set(t.projectId, t);
  const busy = new Set(threads.filter((t) => t.status === 'running' && t.projectId).map((t) => t.projectId as string));
  const entries: Entry[] = [
    ...bots.filter((b) => !b.hidden).map<Entry>((b) => ({ key: `b-${b.id}`, kind: 'dm', bot: b, t: dms.get(b.id) ?? null })),
    ...threads
      .filter((t) => t.kind === 'chat' && !t.parentThreadId)
      .map<Entry>((t) => ({ key: t.id, kind: 'chat', t, members: t.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is BotDTO => !!b) })),
  ];
  const pinned = (e: Entry) => (e.kind === 'dm' ? e.bot.pinned : e.t.pinned);
  entries.sort((a, b) => Number(pinned(b)) - Number(pinned(a)) || (b.t?.lastActivityAt ?? '').localeCompare(a.t?.lastActivityAt ?? ''));
  // Pinned Bots sit as big faces on top, like favourites in a messenger. What waits for you
  // comes first in the list.
  const pinnedBots = bots.filter((b) => b.pinned && !b.hidden);
  const listed = entries.filter((e) => !(e.kind === 'dm' && e.bot.pinned));
  const needs = listed.filter((e) => e.t?.status === 'waiting');
  const rest = listed.filter((e) => e.t?.status !== 'waiting');
  const inbox = unread + approvals.length;
  const initial = (me?.user.name || me?.user.email || '?').trim().charAt(0).toUpperCase();

  const openDM = async (b: BotDTO) => {
    haptic.tap();
    const known = dms.get(b.id);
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
      { title: b.name, message: b.label || undefined, options: ['Privater Chat', 'Neuer Chat mit Bot', 'Bot ansehen', 'Bearbeiten', 'Abbrechen'], cancelButtonIndex: 4 },
      (i) => {
        if (i === 0) openDM(b).catch(() => {});
        if (i === 1) newChat(b.id);
        if (i === 2) router.push({ pathname: '/project/[id]', params: { id: b.id } });
        if (i === 3) router.push({ pathname: '/project-form', params: { id: b.id } });
      },
    );
  };

  const createNew = () => {
    haptic.tap();
    ActionSheetIOS.showActionSheetWithOptions({ options: ['Neuer Chat', 'Neuer Bot', 'Abbrechen'], cancelButtonIndex: 2 }, (i) => {
      if (i === 0) router.push('/new-chat');
      if (i === 1) router.push('/project-form');
    });
  };

  const row = (e: Entry) => {
    const t = e.t;
    const selected = !!t && current.id === t.id;
    const working = (e.kind === 'dm' && busy.has(e.bot.id)) || t?.status === 'running';
    const waiting = t?.status === 'waiting' || t?.status === 'paused';
    const title = e.kind === 'dm' ? e.bot.name : e.t.title;
    const preview = working
      ? 'arbeitet …'
      : waiting
        ? t?.status === 'waiting'
          ? 'wartet auf deine Freigabe'
          : 'pausiert'
        : t?.preview || (e.kind === 'dm' ? e.bot.label || 'Schreib eine Nachricht' : e.t.topic || e.members.map((m) => m.name).join(', '));
    const avatar =
      e.kind === 'dm' ? (
        <BotFace bot={e.bot} size={56} />
      ) : (
        <View style={s.tile}>
          <Text style={s.hash}>#</Text>
          <View style={s.tileAv}>{e.members.length > 1 ? <BotStack bots={e.members} size={16} max={2} /> : <BotFace bot={e.members[0]} size={17} />}</View>
        </View>
      );
    const inner = (
      <>
        <View>
          {avatar}
          {working && <View style={s.live} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={s.rowTop}>
            <Text style={s.rowTitle} numberOfLines={1}>
              {title}
            </Text>
            {e.kind === 'dm' && !!e.bot.label && (
              <Text style={s.rowRole} numberOfLines={1}>
                {e.bot.label}
              </Text>
            )}
            <View style={{ flex: 1 }} />
            {t && !working && <Text style={s.time}>{relTime(t.lastActivityAt)}</Text>}
          </View>
          <Text style={[s.preview, working && { color: C.accent }, waiting && { color: C.orange }]} numberOfLines={1}>
            {preview}
          </Text>
        </View>
      </>
    );
    if (e.kind === 'chat')
      return (
        <ChatMenu key={e.key} thread={e.t} onOpen={() => openThread(e.t.id)} onRemoved={() => current.id === e.t.id && newChat()}>
          <PressRow rowStyle={[s.item, s.entry, selected && s.pressed]} pressedStyle={s.pressed}>
            {inner}
          </PressRow>
        </ChatMenu>
      );
    return (
      <Pressable key={e.key} onPress={() => openDM(e.bot).catch(() => {})} onLongPress={() => botActions(e.bot)} style={({ pressed }) => [s.item, s.entry, (pressed || selected) && s.pressed]}>
        {inner}
      </Pressable>
    );
  };

  return (
    <View style={[s.root, { width, paddingTop: insets.top + 8 }]}>
      <View style={s.head}>
        <Text style={s.title}>Chats</Text>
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

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>
        {pinnedBots.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pins}>
            {pinnedBots.map((b) => (
              <Pressable key={b.id} onPress={() => openDM(b).catch(() => {})} onLongPress={() => botActions(b)} style={({ pressed }) => [s.pin, pressed && { opacity: 0.7 }]}>
                <View>
                  <BotFace bot={b} size={66} />
                  {busy.has(b.id) && <View style={[s.live, s.pinLive]} />}
                </View>
                <Text style={s.pinName} numberOfLines={1}>
                  {b.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {needs.length > 0 && <Text style={[s.section, s.sectionFirst]}>Braucht dich</Text>}
        {needs.map(row)}
        {needs.length > 0 && rest.length > 0 && <Text style={s.section}>Chats</Text>}
        {rest.map(row)}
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
        <Pressable onPress={createNew} style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.85 }]}>
          <SymbolView name="square.and.pencil" size={17} tintColor={C.background} weight="semibold" />
          <Text style={s.newText}>Neu</Text>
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
  entry: { paddingVertical: 7, gap: 13, minHeight: 72 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowTitle: { flexShrink: 1, fontSize: 17.5, fontWeight: '600', color: C.label },
  rowRole: { flexShrink: 2, fontSize: 15.5, color: C.secondary },
  preview: { fontSize: 15.5, color: C.secondary, marginTop: 2 },
  pins: { paddingHorizontal: 14, gap: 14, paddingBottom: 10 },
  pin: { width: 74, alignItems: 'center', gap: 6 },
  pinName: { fontSize: 13, fontWeight: '500', color: C.label, maxWidth: 74 },
  pinLive: { right: 2, bottom: 2, width: 16, height: 16, borderRadius: 8 },
  sectionFirst: { marginTop: 6 },
  tile: { width: 56, height: 56, borderRadius: 18, borderCurve: 'continuous', backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' },
  hash: { fontSize: 22, fontWeight: '800', color: C.secondary },
  tileAv: { position: 'absolute', right: -5, bottom: -5, borderRadius: 12, backgroundColor: C.background, padding: 1.5 },
  live: { position: 'absolute', right: 0, bottom: 0, width: 13, height: 13, borderRadius: 7, backgroundColor: C.accent, borderWidth: 2.5, borderColor: C.background },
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
