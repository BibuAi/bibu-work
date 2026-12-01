import { useEffect } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

// The Bibu character (same geometry as assets/logo.svg): a flat ball with two slanted eyes.
// Positions are fractions of the ball's diameter, taken from the 1024 px master.
const EYES = [
  { cx: 0.633, cy: 0.307 },
  { cx: 0.81, cy: 0.293 },
];
// Horizontal distance of the eye pair's centre from the ball's middle, at rest.
const REST_X = (0.633 + 0.81) / 2 - 0.5;
const EYE_W = 0.087;
const EYE_H = 0.22;

const INK = '#17131F';
const LIGHT = '#EDE9FE';

// Where the eyes glance to, as offsets from the resting spot (fractions of the diameter).
// Each step: [dx, dy, pause before moving in ms]. All targets keep both eyes inside the ball.
const GLANCES: [number, number, number][] = [
  [0, 0, 2200], // rest, upper right
  [-0.28, 0.06, 0], // look left
  [-0.28, 0.06, 1300], // …stay
  [0, 0, 0], // back
  [0, 0, 2600],
  [-0.14, 0.24, 0], // look down
  [-0.14, 0.24, 1100],
  [-0.06, 0.1, 0], // drift towards the middle
  [-0.06, 0.1, 900],
  [0, 0, 0],
];

const ease = Easing.bezier(0.33, 0, 0.2, 1);

export function BibuLogo({ size = 72, animate = true }: { size?: number; animate?: boolean }) {
  const dark = useColorScheme() === 'dark';
  const lid = useSharedValue(1);
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);

  useEffect(() => {
    if (!animate) return;
    // Blink every few seconds, sometimes twice in a row.
    const close = withTiming(0.08, { duration: 80, easing: Easing.in(Easing.quad) });
    const open = withTiming(1, { duration: 130, easing: Easing.out(Easing.quad) });
    lid.value = withRepeat(
      withSequence(withDelay(2600, close), open, withDelay(3400, close), open, withDelay(120, close), open),
      -1,
    );
    // Look around: x and y run the same timeline, so both eyes move together.
    const track = (pick: (g: [number, number, number]) => number) =>
      withRepeat(
        withSequence(
          ...GLANCES.map((g) => withDelay(g[2], withTiming(pick(g), { duration: g[2] ? 1 : 320, easing: ease }))),
        ),
        -1,
      );
    dx.value = track((g) => g[0]);
    dy.value = track((g) => g[1]);
  }, [animate, lid, dx, dy]);

  // The eyes sit on a sphere: their tilt comes from where they are on it. At the resting spot
  // (pair centre 0.22 right of the middle) they lean -18°, upright in the middle and the other way
  // on the left. Towards the edge they also get a little narrower, as if turned away.
  const eyeStyle = useAnimatedStyle(() => {
    const fromCenter = REST_X + dx.value;
    const tilt = (-18 * fromCenter) / REST_X;
    const squeeze = 1 - 0.35 * Math.min(1, Math.abs(fromCenter) / 0.45);
    return {
      transform: [
        { translateX: dx.value * size },
        { translateY: dy.value * size },
        { rotate: `${tilt}deg` },
        { scaleX: squeeze / (1 - 0.35 * (REST_X / 0.45)) },
        { scaleY: lid.value },
      ],
    };
  });

  // In dark mode the ball is light and the eyes dark, so the logo stays visible on black.
  const body = dark ? LIGHT : INK;
  const eye = dark ? INK : '#FFFFFF';
  const w = size * EYE_W;
  const h = size * EYE_H;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: body }}>
      {EYES.map((e, i) => (
        <Animated.View
          key={i}
          style={[
            s.eye,
            {
              width: w,
              height: h,
              borderRadius: w / 2,
              left: e.cx * size - w / 2,
              top: e.cy * size - h / 2,
              backgroundColor: eye,
            },
            eyeStyle,
          ]}
        />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  eye: { position: 'absolute' },
});
