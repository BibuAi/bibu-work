import { GlassView } from 'expo-glass-effect';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';

// Live view of the agent's desktop box ("Bildschirm" permission level), like ScreenView in the web app.
// The core streams JPEG frames as base64 (`screen.frame`) and the session state (`screen.state`).

export type ScreenState = { active: boolean; expiresAt: string | null; frame: string | null };

function left(iso: string | null, now: number) {
  if (!iso) return '';
  const s = Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function LiveDot({ active }: { active: boolean }) {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = active ? withRepeat(withTiming(0.25, { duration: 700 }), -1, true) : 1;
  }, [active, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[s.dot, { backgroundColor: active ? '#FF3B30' : C.tertiary }, style]} />;
}

export function ScreenCard({
  threadId,
  state,
  top,
  onDismiss,
}: {
  threadId: string;
  state: ScreenState;
  top: number;
  onDismiss: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [now, setNow] = useState(() => Date.now());
  const [small, setSmall] = useState(false);
  const [full, setFull] = useState(false);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (!state.active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.active]);

  const stop = () => {
    haptic.firm();
    Alert.alert('Bildschirm-Sitzung beenden?', 'Der Agent verliert sofort den Zugriff auf Maus und Tastatur.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Beenden',
        style: 'destructive',
        onPress: async () => {
          setStopping(true);
          try {
            await api(`/threads/${threadId}/screen/stop`, { body: {} });
            haptic.success();
          } catch (e) {
            haptic.error();
            Alert.alert('Stoppen fehlgeschlagen', e instanceof Error ? e.message : String(e));
          } finally {
            setStopping(false);
          }
        },
      },
    ]);
  };

  if (!state.active && !state.frame) return null;
  const uri = state.frame ? `data:image/jpeg;base64,${state.frame}` : null;
  const title = state.active ? 'Live Bildschirm' : 'Sitzung beendet';

  return (
    <>
      <Animated.View
        entering={FadeIn.duration(220)}
        exiting={FadeOut.duration(160)}
        layout={LinearTransition.duration(240)}
        style={[s.wrap, { top }, small && s.wrapSmall]}
        pointerEvents="box-none">
        <GlassView style={[s.card, small && s.cardSmall]} isInteractive>
          <Pressable
            style={s.head}
            onPress={() => {
              haptic.select();
              setSmall((v) => !v);
            }}>
            <LiveDot active={state.active} />
            <Text style={s.title}>{title}</Text>
            {state.active && <Text style={s.timer}>{left(state.expiresAt, now)}</Text>}
            {!small && <View style={{ flex: 1 }} />}
            {!small && state.active && (
              <Pressable disabled={stopping} onPress={stop} hitSlop={8} style={s.stop}>
                <SymbolView name="stop.fill" size={11} tintColor="#fff" />
                <Text style={s.stopText}>Stopp</Text>
              </Pressable>
            )}
            {!small && !state.active && (
              <Pressable onPress={onDismiss} hitSlop={10}>
                <SymbolView name="xmark.circle.fill" size={20} tintColor={C.tertiary} />
              </Pressable>
            )}
            <SymbolView name={small ? 'chevron.down' : 'chevron.up'} size={12} tintColor={C.secondary} weight="semibold" />
          </Pressable>
          {!small && (
            <Pressable
              onPress={() => {
                if (!uri) return;
                haptic.tap();
                setFull(true);
              }}>
              {uri ? (
                <Image source={{ uri }} style={s.frame} contentFit="contain" transition={120} />
              ) : (
                <View style={[s.frame, s.placeholder]}>
                  <Text style={s.waitText}>Warte auf das erste Bild …</Text>
                </View>
              )}
            </Pressable>
          )}
        </GlassView>
      </Animated.View>

      <Modal visible={full} animationType="fade" onRequestClose={() => setFull(false)} supportedOrientations={['portrait', 'landscape']}>
        <View style={s.full}>
          <ScrollView
            maximumZoomScale={5}
            minimumZoomScale={1}
            centerContent
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ width, height, justifyContent: 'center' }}>
            {uri && <Image source={{ uri }} style={{ width, height }} contentFit="contain" />}
          </ScrollView>
          <View style={[s.fullBar, { top: insets.top + 8 }]}>
            <GlassView style={s.fullPill}>
              <LiveDot active={state.active} />
              <Text style={s.title}>{title}</Text>
              {state.active && <Text style={s.timer}>{left(state.expiresAt, now)}</Text>}
            </GlassView>
            <Pressable
              onPress={() => {
                haptic.tap();
                setFull(false);
              }}>
              <GlassView style={s.close}>
                <SymbolView name="xmark" size={16} tintColor="#fff" weight="semibold" />
              </GlassView>
            </Pressable>
          </View>
          <Text style={[s.hint, { bottom: insets.bottom + 12 }]}>Mit zwei Fingern zoomen</Text>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 20 },
  wrapSmall: { left: undefined, right: undefined, alignSelf: 'center' },
  card: { borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden', paddingBottom: 10 },
  cardSmall: { paddingBottom: 0, borderRadius: 20 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  title: { fontSize: 14, fontWeight: '600', color: C.label },
  timer: { fontSize: 13, color: C.secondary, fontVariant: ['tabular-nums'] },
  stop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FF3B30',
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 13,
  },
  stopText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  frame: { marginHorizontal: 10, aspectRatio: 16 / 10, borderRadius: 14, backgroundColor: '#000' },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  waitText: { color: '#aaa', fontSize: 13 },
  full: { flex: 1, backgroundColor: '#000' },
  fullBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fullPill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 40, borderRadius: 20 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  hint: { position: 'absolute', alignSelf: 'center', color: '#888', fontSize: 12 },
});
