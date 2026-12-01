import { Host, Image, Menu } from '@expo/ui/swift-ui';
import { accessibilityLabel, buttonStyle, contentShape, frame, shapes } from '@expo/ui/swift-ui/modifiers';
import { BlurView } from 'expo-blur';
import { GlassView } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useColorScheme, View } from 'react-native';

import { MaskedView } from '@/components/thread/glyph';
import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';

export const ROUND = 54;

/** Round glass button for the chat header. The glass is a plain view behind the touch target. */
export function RoundButton({ icon, onPress, label }: { icon: SFSymbol; onPress: () => void; label: string }) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      hitSlop={6}
      style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
      <GlassView style={s.round}>
        <SymbolView name={icon} size={21} weight="medium" tintColor={C.label} />
      </GlassView>
    </Pressable>
  );
}

/** Round glass button that opens a native iOS pull-down menu (dropdown). */
export function RoundMenu({ icon, label, children }: { icon: SFSymbol; label: string; children: ReactNode }) {
  return (
    <GlassView style={s.round}>
      <Host style={StyleSheet.absoluteFill}>
        {/* The label itself fills the whole circle, so a tap anywhere on the button opens the menu. */}
        <Menu
          label={
            <Image
              systemName={icon}
              size={21}
              modifiers={[frame({ width: ROUND, height: ROUND }), contentShape(shapes.circle()), accessibilityLabel(label)]}
            />
          }
          modifiers={[buttonStyle('plain')]}>
          {children}
        </Menu>
      </Host>
    </GlassView>
  );
}

/** Soft blur plus fade at an edge, so text scrolling underneath the floating buttons stays readable. */
export function EdgeFade({ height, edge = 'top' }: { height: number; edge?: 'top' | 'bottom' }) {
  const dark = useColorScheme() === 'dark';
  const rgb = dark ? '0,0,0' : '255,255,255';
  const flip = edge === 'bottom';
  const dir = flip ? { start: { x: 0, y: 1 }, end: { x: 0, y: 0 } } : { start: { x: 0, y: 0 }, end: { x: 0, y: 1 } };
  return (
    <View pointerEvents="none" style={[s.edge, flip ? { bottom: 0 } : { top: 0 }, { height }]}>
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <LinearGradient
            colors={['#000', '#000', 'transparent']}
            locations={[0, 0.5, 1]}
            {...dir}
            style={StyleSheet.absoluteFill}
          />
        }>
        <BlurView intensity={20} tint={dark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
      </MaskedView>
      <LinearGradient
        colors={[`rgba(${rgb},0.88)`, `rgba(${rgb},0.55)`, `rgba(${rgb},0)`]}
        locations={[0, 0.55, 1]}
        {...dir}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const s = StyleSheet.create({
  round: { width: ROUND, height: ROUND, borderRadius: ROUND / 2, alignItems: 'center', justifyContent: 'center' },
  edge: { position: 'absolute', left: 0, right: 0 },
});
