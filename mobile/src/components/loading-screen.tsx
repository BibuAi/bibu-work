import { useEffect, useState } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { BibuLogo } from '@/components/bibu-logo';
import { getServer } from '@/lib/api';

// Shown while the app checks the login. It continues the native splash seamlessly: same
// background, Bibu at the same spot and size (the splash image is 120 pt wide, the ball fills
// 52.7 % of it), then Bibu comes alive and looks around, the name fades in below, and after a
// moment a hint says where it connects to.
const BALL = Math.round(120 * 0.527);

export function LoadingScreen() {
  const dark = useColorScheme() === 'dark';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 1600);
    return () => clearTimeout(t);
  }, []);
  const host = getServer().replace(/^https?:\/\//, '');
  return (
    <View style={[s.root, { backgroundColor: dark ? '#000000' : '#FFFFFF' }]}>
      <BibuLogo size={BALL} mood="busy" />
      <View style={s.below} pointerEvents="none">
        <Animated.Text entering={FadeInDown.delay(250).duration(420)} style={[s.name, { color: dark ? '#F2F2F7' : '#16141D' }]}>
          Bibu<Text style={{ color: dark ? '#8E8E93' : '#7D7B8A', fontWeight: '600' }}>Work</Text>
        </Animated.Text>
        {slow && (
          <Animated.Text entering={FadeIn.duration(400)} style={[s.hint, { color: dark ? '#8E8E93' : '#7D7B8A' }]}>
            Verbinde mit {host} …
          </Animated.Text>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  below: { position: 'absolute', top: '50%', marginTop: BALL / 2 + 22, alignItems: 'center', gap: 8 },
  name: { fontSize: 24, fontWeight: '800', letterSpacing: -0.6 },
  hint: { fontSize: 13 },
});
