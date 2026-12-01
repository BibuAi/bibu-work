import { router } from 'expo-router';
import { GlassView } from 'expo-glass-effect';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ChatMenu } from '@/components/chat-menu';
import { PressRow } from '@/components/press-row';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import { STATUS } from '@/lib/format';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { ThreadDTO } from '@/lib/types';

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

export function Sidebar({ width }: { width: number }) {
  const insets = useSafeAreaInsets();
  const { me } = useAuth();
  const { threads, unread, approvals, upsertThread, removeThread } = useData();
  const { current, openThread, newChat } = useNav();
  const recent = threads.filter((t) => !t.parentThreadId);
  const pinned = recent.filter((t) => t.pinned);
  const others = recent.filter((t) => !t.pinned);
  const inbox = unread + approvals.length;
  const initial = (me?.user.name || me?.user.email || '?').trim().charAt(0).toUpperCase();

  const row = (t: ThreadDTO) => {
    const st = STATUS[t.status];
    const selected = current.id === t.id;
    return (
      <ChatMenu key={t.id} thread={t} onOpen={() => openThread(t.id)} onRemoved={() => current.id === t.id && newChat()}>
      <PressRow rowStyle={[s.item, selected && s.pressed]} pressedStyle={s.pressed}>
        <View>
          <SymbolView
            name={t.pinned ? 'pin' : t.projectId ? 'folder' : 'bubble.left'}
            size={19}
            tintColor={C.label}
          />
          {st && <View style={[s.dot, { backgroundColor: st.color }]} />}
        </View>
        <Text style={s.itemText} numberOfLines={1}>
          {t.title}
        </Text>
      </PressRow>
      </ChatMenu>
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

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>
        <NavItem icon="folder" label="Projekte" onPress={() => router.push('/projects')} />
        <NavItem icon="point.3.connected.trianglepath.dotted" label="Workflows" onPress={() => router.push('/workflows')} />
        <NavItem icon="clock.arrow.circlepath" label="Automatisierungen" onPress={() => router.push('/automations')} />
        <NavItem icon="puzzlepiece.extension" label="Erweiterungen" onPress={() => router.push('/extensions')} />

        {pinned.length > 0 && <Text style={s.section}>Angeheftet</Text>}
        {pinned.map(row)}
        {others.length > 0 && <Text style={s.section}>Zuletzt verwendet</Text>}
        {others.slice(0, 60).map(row)}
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
        <Pressable onPress={() => newChat()} style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.85 }]}>
          <SymbolView name="plus" size={17} tintColor={C.background} weight="semibold" />
          <Text style={s.newText}>Neuer Chat</Text>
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
