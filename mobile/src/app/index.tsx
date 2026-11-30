import { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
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
import { haptic } from '@/lib/haptics';
import { ThreadScreen } from '@/components/thread/thread-screen';
import { SPRING, useNav } from '@/lib/nav';
import { C } from '@/lib/theme';

// Start page: the current chat, with the sidebar underneath. Swipe right (or tap the menu button)
// to slide the chat aside and reveal the sidebar; swipe left or tap the chat to close it.
export default function Home() {
  const { width } = useWindowDimensions();
  const W = Math.min(width * 0.84, 380);
  const { drawer, current, closeDrawer } = useNav();
  const start = useSharedValue(0);
  const [open, setOpen] = useState(false);

  useAnimatedReaction(
    () => drawer.value > 0.02,
    (v, prev) => {
      if (v !== prev) runOnJS(setOpen)(v);
    },
  );

  // Close the keyboard on the JS thread once the sidebar starts to open. (Calling Keyboard from the
  // gesture worklet crashes: the Keyboard object cannot be copied to the UI runtime.)
  const first = useRef(true);
  useEffect(() => {
    if (open) Keyboard.dismiss();
    if (first.current) first.current = false;
    else haptic.soft();
  }, [open]);

  const pan = usePanGesture({
    activeOffsetX: [-14, 14],
    failOffsetY: [-14, 14],
    onBegin: () => {
      'worklet';
      start.value = drawer.value;
    },
    onUpdate: (e) => {
      'worklet';
      drawer.value = Math.min(1, Math.max(0, start.value + e.translationX / W));
    },
    onDeactivate: (e) => {
      'worklet';
      const target = e.velocityX > 450 ? 1 : e.velocityX < -450 ? 0 : drawer.value > 0.5 ? 1 : 0;
      drawer.value = withSpring(target, { ...SPRING, velocity: e.velocityX / W });
    },
  });

  const main = useAnimatedStyle(() => ({
    transform: [{ translateX: drawer.value * W }],
    borderRadius: interpolate(drawer.value, [0, 0.15], [0, 46], 'clamp'),
  }));
  const side = useAnimatedStyle(() => ({
    transform: [{ translateX: (drawer.value - 1) * W * 0.25 }],
    opacity: interpolate(drawer.value, [0, 1], [0.3, 1]),
  }));
  const dim = useAnimatedStyle(() => ({ opacity: drawer.value * 0.4 }));

  return (
    // The pan covers sidebar and chat: swiping left on the sidebar closes it, and once the pan
    // takes over, iOS cancels the touch so a chat row underneath is not opened by accident.
    <GestureDetector gesture={pan}>
      <View style={s.root}>
        <Animated.View style={[StyleSheet.absoluteFill, side]}>
          <Sidebar width={W} />
        </Animated.View>
        <Animated.View style={[s.main, main]}>
          <ThreadScreen key={current.nonce} initialId={current.id} projectId={current.projectId} />
          <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, s.dim, dim]}>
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
    borderColor: C.separator,
  },
  dim: { backgroundColor: '#000' },
});
