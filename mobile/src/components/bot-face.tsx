import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { botColor, eyeShape } from '@/lib/bots';
import { C } from '@/lib/theme';
import type { BotDTO } from '@/lib/types';

// A Bot's face for lists and headers: its flat ball in its colour with its eyes, looking up and to
// the right like the logo. Same geometry as apps/web/components/BrandMark.tsx (100 unit box).
const EYE = 12.9;
const CENTERS: Array<[number, number]> = [
  [62.6, 35],
  [81, 33.1],
];

export function BotFace({ bot, size = 28 }: { bot: Pick<BotDTO, 'color' | 'eyes'> | null | undefined; size?: number }) {
  const dark = useColorScheme() === 'dark';
  const c = botColor(bot?.color, dark);
  const shape = eyeShape(bot?.eyes);
  const k = size / 100;
  const w = EYE * shape.w * k;
  const h = EYE * shape.h * k;
  const r = Math.min(EYE * shape.r * k, w / 2, h / 2);
  return (
    <View style={{ width: size, height: size }}>
      <View style={[s.ball, { left: 4 * k, top: 4 * k, width: 92 * k, height: 92 * k, borderRadius: 46 * k, backgroundColor: c.ball }]} />
      {CENTERS.map(([cx, cy]) => (
        <View
          key={cx}
          style={[s.eye, { left: cx * k - w / 2, top: cy * k - h / 2, width: w, height: h, borderRadius: r, backgroundColor: c.eye, transform: [{ rotate: '-8deg' }] }]}
        />
      ))}
    </View>
  );
}

/** Several Bots of a chat, overlapping a little. */
export function BotStack({ bots, size = 22, max = 3 }: { bots: Array<Pick<BotDTO, 'id' | 'color' | 'eyes'>>; size?: number; max?: number }) {
  const shown = bots.slice(0, max);
  return (
    <View style={s.stack}>
      {shown.map((b, i) => (
        <View key={b.id} style={[s.stackItem, { marginLeft: i ? -size * 0.38 : 0, zIndex: max - i, borderRadius: size }]}>
          <BotFace bot={b} size={size} />
        </View>
      ))}
      {bots.length > max && <Text style={s.more}>+{bots.length - max}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  ball: { position: 'absolute' },
  eye: { position: 'absolute' },
  stack: { flexDirection: 'row', alignItems: 'center' },
  stackItem: { backgroundColor: C.background, padding: 1 },
  more: { marginLeft: 3, fontSize: 12, fontWeight: '600', color: C.secondary },
});
