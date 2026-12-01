import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Svg, { G, Path, Rect } from 'react-native-svg';

import { botColor, eyeShape } from '@/lib/bots';
import { ACCESSORY_FRAME, botAccessory, botShape, type AccessoryPiece } from '@/lib/botshapes';
import { C } from '@/lib/theme';
import type { BotDTO } from '@/lib/types';

// A Bot's face for lists and headers: its body (ball, cube, capsule, blob or egg) in its colour,
// its eyes looking up and to the right, and an accessory. Same drawing as the web's BrandMark.
const EYE = 12.9;
const CENTERS: Array<[number, number]> = [
  [62.6, 35],
  [81, 33.1],
];

type Look = Pick<BotDTO, 'color' | 'eyes'> & Partial<Pick<BotDTO, 'shape' | 'accessory'>>;

export function pieceColor(p: AccessoryPiece, ball: string, key: 'fill' | 'stroke') {
  const v = p[key];
  return v === 'body' ? ball : (v ?? 'none');
}

/** The body, eyes and accessory as SVG children in the 100 × 100 box (without eyes: noEyes). */
export function BotShapes({ bot, ball, eye, noEyes = false }: { bot: Look | null | undefined; ball: string; eye: string; noEyes?: boolean }) {
  const e = eyeShape(bot?.eyes);
  const w = EYE * e.w;
  const h = EYE * e.h;
  const r = Math.min(EYE * e.r, w / 2, h / 2);
  const acc = botAccessory(bot?.accessory);
  const body = botShape(bot?.shape);
  const phones = acc.id === 'headphones';
  return (
    <>
      <G transform={acc.pieces.length ? ACCESSORY_FRAME : undefined}>
        {phones && <Path d={acc.pieces[0]!.d} fill="none" stroke={acc.pieces[0]!.stroke} strokeWidth={acc.pieces[0]!.width} strokeLinecap="round" />}
        <Path d={body.d} fill={ball} />
        {!noEyes && CENTERS.map(([cx, cy]) => <Rect key={cx} x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={r} fill={eye} transform={`rotate(-8 ${cx} ${cy})`} />)}
        {phones && acc.pieces.slice(1).map((p) => <Path key={p.d} d={p.d} fill={pieceColor(p, ball, 'fill')} />)}
      </G>
      {!phones &&
        acc.pieces.map((p) => (
          <Path key={p.d} d={p.d} fill={pieceColor(p, ball, 'fill')} stroke={p.stroke ? pieceColor(p, ball, 'stroke') : undefined} strokeWidth={p.width} strokeLinecap="round" />
        ))}
    </>
  );
}

export function BotFace({ bot, size = 28 }: { bot: Look | null | undefined; size?: number }) {
  const dark = useColorScheme() === 'dark';
  const c = botColor(bot?.color, dark);
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <BotShapes bot={bot} ball={c.ball} eye={c.eye} />
    </Svg>
  );
}

/** Several Bots of a chat, overlapping a little. */
export function BotStack({ bots, size = 22, max = 3 }: { bots: Array<Look & Pick<BotDTO, 'id'>>; size?: number; max?: number }) {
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
  stack: { flexDirection: 'row', alignItems: 'center' },
  stackItem: { backgroundColor: C.background, padding: 1 },
  more: { marginLeft: 3, fontSize: 12, fontWeight: '600', color: C.secondary },
});
