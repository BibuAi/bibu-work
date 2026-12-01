import { Image } from 'expo-image';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { APP_ICONS, currentIcon, iconsSupported, setIcon, type AppIconName } from '@/lib/app-icon';
import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';

/** Row of app icon previews; tapping one switches the home screen icon. */
export function IconPicker() {
  const supported = iconsSupported();
  const [active, setActive] = useState<AppIconName | null>(() => currentIcon());

  const pick = async (name: AppIconName | null) => {
    if (name === active) return;
    if (!supported) {
      haptic.warning();
      Alert.alert('Nur in der installierten App', 'In Expo Go lässt sich das App-Icon nicht ändern. In der App aus AltStore geht es.');
      return;
    }
    haptic.select();
    try {
      await setIcon(name);
      setActive(name);
    } catch (e) {
      haptic.error();
      Alert.alert('Icon nicht geändert', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <View style={s.row}>
      {APP_ICONS.map((ic) => {
        const on = ic.name === active;
        return (
          <Pressable key={ic.label} onPress={() => pick(ic.name)} style={s.item}>
            <View style={[s.ring, on && s.ringOn]}>
              <Image source={ic.preview} style={[s.icon, !supported && { opacity: 0.55 }]} />
            </View>
            <Text style={[s.label, on && s.labelOn]}>{ic.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, width: '100%' },
  item: { alignItems: 'center', gap: 6 },
  ring: { padding: 3, borderRadius: 18, borderCurve: 'continuous', borderWidth: 2, borderColor: 'transparent' },
  ringOn: { borderColor: C.accent },
  icon: { width: 50, height: 50, borderRadius: 13, borderCurve: 'continuous' },
  label: { fontSize: 12, color: C.secondary },
  labelOn: { color: C.accent, fontWeight: '600' },
});
