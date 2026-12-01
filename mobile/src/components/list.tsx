import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ColorValue,
} from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';

// List building blocks in the app's own style (same look as Projekte and Mitteilungen):
// rounded groups on the grouped background, monochrome icons, hairline dividers.

export const listLayout = LinearTransition.duration(240);

export type Action = { label: string; run: () => void; destructive?: boolean };

export function showActions(title: string, actions: Action[]) {
  if (actions.length === 0) return;
  haptic.tap();
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title,
      options: [...actions.map((a) => a.label), 'Abbrechen'],
      destructiveButtonIndex: actions.flatMap((a, i) => (a.destructive ? [i] : [])),
      cancelButtonIndex: actions.length,
    },
    (i) => actions[i]?.run(),
  );
}

export function ListPage({ onRefresh, children }: { onRefresh?: () => Promise<unknown>; children: ReactNode }) {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: C.grouped }}
      contentContainerStyle={s.page}
      keyboardDismissMode="on-drag"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await onRefresh().catch(() => {});
              setRefreshing(false);
            }}
          />
        ) : undefined
      }>
      {children}
    </ScrollView>
  );
}

/** Quiet filter chips, the selected one filled like the "Neuer Chat" button. */
export function Chips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string; count?: number }[];
  onChange: (v: T) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={{ marginHorizontal: -16 }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            onPress={() => {
              if (on) return;
              haptic.select();
              onChange(o.id);
            }}
            style={[s.chip, on && s.chipOn]}>
            <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
            {!!o.count && <Text style={[s.chipCount, on && s.chipTextOn]}>{o.count}</Text>}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Header({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.header}>
      <Text style={s.headerText}>{title}</Text>
      {action && (
        <Text
          style={s.headerAction}
          onPress={() => {
            haptic.tap();
            onAction?.();
          }}>
          {action}
        </Text>
      )}
    </View>
  );
}

export function Group({ children }: { children: ReactNode }) {
  return (
    <Animated.View layout={listLayout} style={s.group}>
      {children}
    </Animated.View>
  );
}

/** Small coloured status text with a dot, instead of loud pills. */
export function Status({ label, color }: { label: string; color: ColorValue }) {
  return (
    <View style={s.status}>
      <View style={[s.statusDot, { backgroundColor: color }]} />
      <Text style={[s.statusText, { color }]}>{label}</Text>
    </View>
  );
}

export function Item({
  icon,
  title,
  subtitle,
  meta,
  status,
  trailing,
  onPress,
  dimmed,
  last,
  children,
}: {
  icon: SFSymbol;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  status?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  dimmed?: boolean;
  last?: boolean;
  children?: ReactNode;
}) {
  return (
    <Animated.View entering={FadeIn.duration(180)} layout={listLayout}>
      <Pressable
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => [s.row, pressed && { backgroundColor: C.fillStrong }]}>
        <View style={s.icon}>
          <SymbolView name={icon} size={17} tintColor={dimmed ? C.tertiary : C.label} />
        </View>
        <View style={[s.main, !last && s.divider]}>
          <View style={s.top}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[s.title, dimmed && { color: C.secondary }]} numberOfLines={1}>
                {title}
              </Text>
              {status}
              {!!subtitle && (
                <Text style={s.subtitle} numberOfLines={2}>
                  {subtitle}
                </Text>
              )}
              {!!meta && (
                <Text style={s.meta} numberOfLines={1}>
                  {meta}
                </Text>
              )}
            </View>
            {trailing}
          </View>
          {children}
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function PillButton({ label, icon, onPress, busy }: { label: string; icon?: SFSymbol; onPress: () => void; busy?: boolean }) {
  if (busy) return <ActivityIndicator style={{ marginHorizontal: 14 }} />;
  return (
    <Pressable
      hitSlop={6}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [s.pill, pressed && { opacity: 0.75 }]}>
      {icon && <SymbolView name={icon} size={12} tintColor="#fff" weight="semibold" />}
      <Text style={s.pillText}>{label}</Text>
    </Pressable>
  );
}

export function Placeholder({ icon, title, text }: { icon: SFSymbol; title: string; text?: string }) {
  return (
    <View style={s.empty}>
      <SymbolView name={icon} size={36} tintColor={C.tertiary} />
      <Text style={s.emptyTitle}>{title}</Text>
      {text && <Text style={s.emptyText}>{text}</Text>}
    </View>
  );
}

export function Spinner() {
  return (
    <View style={s.empty}>
      <ActivityIndicator />
    </View>
  );
}

export function Note({ children }: { children: string }) {
  return <Text style={s.note}>{children}</Text>;
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 10, paddingBottom: 100 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: C.cell,
  },
  chipOn: { backgroundColor: C.label },
  chipText: { fontSize: 14.5, fontWeight: '600', color: C.label },
  chipCount: { fontSize: 13, fontWeight: '600', color: C.tertiary },
  chipTextOn: { color: C.background },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 10 },
  headerText: { fontSize: 15, fontWeight: '600', color: C.secondary, marginLeft: 4 },
  headerAction: { fontSize: 15, color: C.accent, marginRight: 4 },
  group: { backgroundColor: C.cell, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  row: { flexDirection: 'row', paddingLeft: 14 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: C.fill,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 11,
  },
  main: { flex: 1, marginLeft: 12, paddingVertical: 12, paddingRight: 14, gap: 8 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 16, fontWeight: '600', color: C.label },
  subtitle: { fontSize: 14, color: C.secondary, lineHeight: 19 },
  meta: { fontSize: 12.5, color: C.tertiary },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 12.5, fontWeight: '600' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 13,
    borderRadius: 15,
    backgroundColor: C.accent,
  },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 44, paddingHorizontal: 30 },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: C.label },
  emptyText: { fontSize: 14.5, color: C.secondary, textAlign: 'center', lineHeight: 20 },
  note: { fontSize: 13, color: C.tertiary, marginHorizontal: 6, lineHeight: 18 },
});
