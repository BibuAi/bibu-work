import { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { Sidebar } from '@/components/shell/sidebar';
import { ThreadScreen } from '@/components/thread/thread-screen';
import { WorkspacePanel } from '@/components/thread/workspace-panel';
import { haptic } from '@/lib/haptics';
import { SPRING, useNav } from '@/lib/nav';
import { C } from '@/lib/theme';

type Side = 'left' | 'right' | null;

// Start page: the current chat between two drawers. Swipe right for the sidebar with the chats,
// swipe left for the chat's workspace (files, terminal, browser, checkpoints). Tap the chat to close.
export default function Home() {
  const { width } = useWindowDimensions();
  const W = Math.min(width * 0.84, 380);
  const PW = Math.min(width * 0.9, 440);
  const { drawer, current, closeDrawer, openThread } = useNav();
  // Tapping a Live Activity opens bibuwork://?thread=<id>.
  const { thread } = useLocalSearchParams<{ thread?: string }>();
  useEffect(() => {
    if (!thread) return;
    openThread(thread);
    router.setParams({ thread: undefined });
  }, [thread, openThread]);
  const start = useSharedValue(0);
  const panelAllowed = useSharedValue(current.id ? 1 : 0);
  const [side, setSide] = useState<Side>(null);

  useEffect(() => {
    panelAllowed.value = current.id ? 1 : 0;
  }, [current.id, panelAllowed]);

  useAnimatedReaction(
    () => (drawer.value > 0.02 ? 'left' : drawer.value < -0.02 ? 'right' : null),
    (v, prev) => {
      if (v !== prev) runOnJS(setSide)(v);
    },
  );

  // Close the keyboard on the JS thread when a drawer opens. (Calling Keyboard from the gesture
  // worklet crashes: the Keyboard object cannot be copied to the UI runtime.)
  const first = useRef(true);
  useEffect(() => {
    if (side) Keyboard.dismiss();
    if (first.current) first.current = false;
    else haptic.soft();
  }, [side]);

  const pan = usePanGesture({
    activeOffsetX: [-14, 14],
    failOffsetY: [-14, 14],
    onBegin: () => {
      'worklet';
      start.value = drawer.value;
    },
    onUpdate: (e) => {
      'worklet';
      // From an open drawer you can only go back to the chat, not straight to the other side.
      const min = start.value > 0.5 ? 0 : panelAllowed.value ? -1 : 0;
      const max = start.value < -0.5 ? 0 : 1;
      const delta = drawer.value >= 0 && start.value >= 0 ? e.translationX / W : e.translationX / PW;
      drawer.value = Math.min(max, Math.max(min, start.value + delta));
    },
    onDeactivate: (e) => {
      'worklet';
      const x = drawer.value;
      const projected = x + (e.velocityX / (x >= 0 ? W : PW)) * 0.25;
      let target = Math.round(Math.min(1, Math.max(-1, projected)));
      if (start.value > 0.5 && target < 0) target = 0;
      if (start.value < -0.5 && target > 0) target = 0;
      if (!panelAllowed.value && target < 0) target = 0;
      drawer.value = withSpring(target, { ...SPRING, velocity: e.velocityX / (x >= 0 ? W : PW) });
    },
  });

  const main = useAnimatedStyle(() => {
    const d = drawer.value;
    return {
      transform: [{ translateX: d >= 0 ? d * W : d * PW }],
      borderRadius: interpolate(Math.abs(d), [0, 0.15], [0, 46], 'clamp'),
    };
  });
  const left = useAnimatedStyle(() => ({
    opacity: drawer.value > 0 ? interpolate(drawer.value, [0, 1], [0.3, 1]) : 0,
    transform: [{ translateX: (Math.max(0, drawer.value) - 1) * W * 0.25 }],
  }));
  const right = useAnimatedStyle(() => ({
    opacity: drawer.value < 0 ? interpolate(-drawer.value, [0, 1], [0.3, 1]) : 0,
    transform: [{ translateX: (1 + Math.min(0, drawer.value)) * PW * 0.25 }],
  }));
  const dim = useAnimatedStyle(() => ({ opacity: Math.abs(drawer.value) * 0.4 }));

  return (
    // The pan covers drawers and chat: once it takes over, iOS cancels the touch, so a row
    // underneath is not opened by accident.
    <GestureDetector gesture={pan}>
      <View style={s.root}>
        <Animated.View style={[StyleSheet.absoluteFill, left]} pointerEvents={side === 'left' ? 'auto' : 'none'}>
          <Sidebar width={W} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, right]} pointerEvents={side === 'right' ? 'auto' : 'none'}>
          {side === 'right' && current.id && <WorkspacePanel threadId={current.id} width={PW} />}
        </Animated.View>
        <Animated.View style={[s.main, main]}>
          <ThreadScreen key={current.nonce} initialId={current.id} projectId={current.projectId} initialDraft={current.draft} kind={current.kind} />
          <Animated.View pointerEvents={side ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, s.dim, dim]}>
            <Pressable style={{ flex: 1 }} onPress={closeDrawer} />
          </Animated.View>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.background },
  main: {
    flex: 1,
    overflow: 'hidden',
    borderCurve: 'continuous',
    backgroundColor: C.background,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: C.separator,
  },
  dim: { backgroundColor: '#000' },
});
