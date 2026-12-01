import { useEffect } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

// Bibu, the BibuWork character: a cel shaded ball with two rounded square eyes on its surface.
// The head turns in 3D (yaw/pitch), so the eyes slide over the sphere and foreshorten towards the
// edge. Same geometry as the flat logo (scripts/make-logo.mjs) and the web bot
// (apps/web/components/auth/Bot.tsx).

export type BibuMood = 'idle' | 'password' | 'busy' | 'error' | 'success';

const REST_YAW = 0.49;
const REST_PITCH = 0.41;
const EYE_GAP = 0.227;
const PAIR_ROLL = 0.3;
const EYE = 0.28;
const EYE_R = 0.073;
const TILT = (-8 * Math.PI) / 180;

const SPRING = { damping: 15, stiffness: 120, mass: 1 };
const ease = Easing.bezier(0.33, 0, 0.2, 1);

// Idle glances relative to the resting pose: [yaw, pitch, hold before moving in ms].
const GLANCES: [number, number, number][] = [
  [0, 0, 2600],
  [-0.75, -0.2, 0],
  [-0.75, -0.2, 1400],
  [0, 0, 0],
  [0, 0, 2400],
  [-0.35, -0.62, 0],
  [-0.35, -0.62, 1200],
  [-0.2, -0.25, 0],
  [-0.2, -0.25, 900],
  [0, 0, 0],
];

/** 4x4 transform that places an eye (a view centred on the ball) on the turned sphere. */
function eyeMatrix(side: number, yaw: number, pitch: number, lid: number, r: number): number[] {
  'worklet';
  const x = side * EYE_GAP * Math.cos(PAIR_ROLL);
  const y = -side * EYE_GAP * Math.sin(PAIR_ROLL);
  const z = Math.sqrt(1 - x * x - y * y);
  // Tangent frame at the eye: v down the sphere, u to the right (u = v × p).
  let v0x = -x * y;
  let v0y = 1 - y * y;
  let v0z = -z * y;
  const l = Math.sqrt(v0x * v0x + v0y * v0y + v0z * v0z);
  v0x /= l;
  v0y /= l;
  v0z /= l;
  const u0x = v0y * z - v0z * y;
  const u0y = v0z * x - v0x * z;
  const u0z = v0x * y - v0y * x;
  const t = TILT * Math.max(-1.2, Math.min(1.2, yaw / REST_YAW));
  const ct = Math.cos(t);
  const st = Math.sin(t);
  const ux = ct * u0x + st * v0x;
  const uy = ct * u0y + st * v0y;
  const uz = ct * u0z + st * v0z;
  const vx = -st * u0x + ct * v0x;
  const vy = -st * u0y + ct * v0y;
  const vz = -st * u0z + ct * v0z;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  // Rotate a vector by yaw, then pitch; returns screen x and y.
  const rx = (a: number, c: number) => a * cy + c * sy;
  const ry = (a: number, b: number, c: number) => b * cp - (-a * sy + c * cy) * sp;
  return [rx(ux, uz), ry(ux, uy, uz), 0, 0, rx(vx, vz) * lid, ry(vx, vy, vz) * lid, 0, 0, 0, 0, 1, 0, rx(x, z) * r, ry(x, y, z) * r, 0, 1];
}

const PALETTE = {
  light: { shadow: '#0E0B14', mid: '#1C1727', top: '#241E33', eye: '#FFFFFF' },
  dark: { shadow: '#C9BEF3', mid: '#E6E0FD', top: '#F4F1FF', eye: '#17131F' },
};

export function BibuLogo({
  size = 72,
  animate = true,
  mood = 'idle',
  shadow = false,
}: {
  size?: number;
  animate?: boolean;
  mood?: BibuMood;
  /** A soft shadow on the ground below, for the login screen. */
  shadow?: boolean;
}) {
  const c = PALETTE[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const r = size / 2;
  const yaw = useSharedValue(REST_YAW);
  const pitch = useSharedValue(REST_PITCH);
  const lidL = useSharedValue(1);
  const lidR = useSharedValue(1);
  const blink = useSharedValue(1);
  const smile = useSharedValue(0);
  const float = useSharedValue(0);
  const hop = useSharedValue(0);

  // Blinking and floating run all the time.
  useEffect(() => {
    if (!animate) return;
    const close = withTiming(0.12, { duration: 70, easing: Easing.in(Easing.quad) });
    const open = withTiming(1, { duration: 120, easing: Easing.out(Easing.quad) });
    blink.value = withRepeat(withSequence(withDelay(2600, close), open, withDelay(3400, close), open, withDelay(110, close), open), -1);
    float.value = withRepeat(withTiming(1, { duration: 1850, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => {
      cancelAnimation(blink);
      cancelAnimation(float);
    };
  }, [animate, blink, float]);

  // Where Bibu looks and how its eyes are, per mood.
  useEffect(() => {
    if (!animate) return;
    const eyes = (l: number, rr = l) => {
      lidL.value = withSpring(l, { damping: 18, stiffness: 400 });
      lidR.value = withSpring(rr, { damping: 18, stiffness: 400 });
    };
    smile.value = withSpring(mood === 'success' ? 1 : 0, SPRING);
    if (mood === 'idle') {
      eyes(1);
      const track = (pick: (g: [number, number, number]) => number, rest: number) =>
        withRepeat(withSequence(...GLANCES.map((g) => withDelay(g[2], withTiming(rest + pick(g), { duration: g[2] ? 1 : 360, easing: ease })))), -1);
      yaw.value = withSequence(withSpring(REST_YAW, SPRING), track((g) => g[0], REST_YAW));
      pitch.value = withSequence(withSpring(REST_PITCH, SPRING), track((g) => g[1], REST_PITCH));
    } else if (mood === 'password') {
      // Looks away politely and closes its eyes.
      eyes(0.15);
      yaw.value = withSpring(-0.62, SPRING);
      pitch.value = withSpring(0.5, SPRING);
    } else if (mood === 'busy') {
      eyes(1);
      yaw.value = withRepeat(withSequence(withTiming(0.55, { duration: 650, easing: ease }), withTiming(-0.05, { duration: 650, easing: ease })), -1, true);
      pitch.value = withRepeat(withSequence(withTiming(0.62, { duration: 650, easing: ease }), withTiming(0.38, { duration: 650, easing: ease })), -1, true);
    } else if (mood === 'error') {
      // A quick head shake, eyes a little lowered.
      eyes(0.62);
      pitch.value = withSpring(-0.25, SPRING);
      yaw.value = withSequence(
        withTiming(-0.4, { duration: 70 }),
        withTiming(0.4, { duration: 90 }),
        withTiming(-0.28, { duration: 90 }),
        withTiming(0.28, { duration: 90 }),
        withTiming(-0.12, { duration: 80 }),
        withSpring(0, SPRING),
      );
    } else if (mood === 'success') {
      // Happy eyes and a little hop.
      eyes(1);
      yaw.value = withSpring(0, SPRING);
      pitch.value = withSpring(0.12, SPRING);
      hop.value = withSequence(withTiming(-1, { duration: 180, easing: Easing.out(Easing.quad) }), withSpring(0, { damping: 9, stiffness: 260 }));
    }
  }, [mood, animate, yaw, pitch, lidL, lidR, smile, hop]);

  const body = useAnimatedStyle(() => {
    const lift = (animate ? -0.045 * (float.value * 2 - 1) : 0) + hop.value * 0.28;
    const squash = 0.012 * (float.value * 2 - 1);
    return { transform: [{ translateY: lift * r }, { scaleX: 1 + squash }, { scaleY: 1 - squash }] };
  });
  const ground = useAnimatedStyle(() => {
    const f = 1 - 0.045 * (float.value * 2 - 1) * 0.9 + hop.value * 0.25;
    return { opacity: 0.16 * f, transform: [{ scaleX: f }] };
  });
  const left = useAnimatedStyle(() => {
    const h = Math.max(0.15, lidL.value * blink.value) * (1 - 0.25 * smile.value);
    return { transform: [{ matrix: eyeMatrix(-1, yaw.value, pitch.value, h, r) }] };
  });
  const right = useAnimatedStyle(() => {
    const h = Math.max(0.15, lidR.value * blink.value) * (1 - 0.25 * smile.value);
    return { transform: [{ matrix: eyeMatrix(1, yaw.value, pitch.value, h, r) }] };
  });
  const square = useAnimatedStyle(() => ({ opacity: 1 - smile.value }));
  const arc = useAnimatedStyle(() => ({ opacity: smile.value }));

  const e = EYE * r;
  const eyeBox = { width: e, height: e, left: r - e / 2, top: r - e / 2 };
  const circle = (cx: number, cy: number, rad: number, color: string) => ({
    position: 'absolute' as const,
    width: rad * 2 * r,
    height: rad * 2 * r,
    borderRadius: rad * r,
    left: (1 + cx - rad) * r,
    top: (1 + cy - rad) * r,
    backgroundColor: color,
  });

  return (
    <View style={{ width: size, height: shadow ? size * 1.28 : size, alignItems: 'center' }}>
      <Animated.View style={[{ width: size, height: size }, body]}>
        <View style={[s.ball, { width: size, height: size, borderRadius: r, backgroundColor: c.shadow }]}>
          {/* Cel shading: shadow tone, mid tone shifted towards the light, a soft top light. */}
          <View style={circle(-0.11, -0.13, 0.97, c.mid)} />
          <View style={circle(-0.3, -0.36, 0.62, c.top)} />
          {[
            { side: -1, style: left },
            { side: 1, style: right },
          ].map(({ side, style }) => (
            <Animated.View key={side} style={[s.eye, eyeBox, style]}>
              <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: EYE_R * r, backgroundColor: c.eye }, square]} />
              <Animated.View
                style={[
                  s.arc,
                  { width: e * 0.95, height: e * 0.5, borderTopLeftRadius: e, borderTopRightRadius: e, borderWidth: e * 0.24, borderColor: c.eye, left: e * 0.025, top: e * 0.25 },
                  arc,
                ]}
              />
            </Animated.View>
          ))}
        </View>
        {/* Glossy highlight. */}
        <View style={[s.spec, { width: 0.34 * r, height: 0.17 * r, borderRadius: 0.085 * r, left: (1 - 0.5 - 0.17) * r, top: (1 - 0.56 - 0.085) * r }]} />
      </Animated.View>
      {shadow && <Animated.View style={[s.ground, { width: 1.44 * r, height: 0.2 * r, borderRadius: r, marginTop: 0.32 * r }, ground]} />}
    </View>
  );
}

const s = StyleSheet.create({
  ball: { overflow: 'hidden' },
  eye: { position: 'absolute' },
  arc: { position: 'absolute', borderBottomWidth: 0, backgroundColor: 'transparent' },
  spec: { position: 'absolute', backgroundColor: '#FFFFFF', opacity: 0.8, transform: [{ rotate: '-38deg' }] },
  ground: { backgroundColor: '#17131F' },
});
