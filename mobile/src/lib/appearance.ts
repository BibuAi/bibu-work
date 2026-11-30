import * as SecureStore from 'expo-secure-store';
import { Appearance } from 'react-native';

export type ThemePref = 'system' | 'light' | 'dark';

const KEY = 'bibu.theme';
let current: ThemePref = 'system';

export function currentTheme() {
  return current;
}

/** Overrides the colour scheme for the whole app, native views and SwiftUI included. */
export function applyTheme(pref: ThemePref) {
  current = pref;
  Appearance.setColorScheme(pref === 'system' ? 'unspecified' : pref);
}

export async function loadTheme(): Promise<ThemePref> {
  const v = (await SecureStore.getItemAsync(KEY).catch(() => null)) as ThemePref | null;
  const pref = v === 'light' || v === 'dark' ? v : 'system';
  applyTheme(pref);
  return pref;
}

export async function saveTheme(pref: ThemePref) {
  applyTheme(pref);
  await SecureStore.setItemAsync(KEY, pref).catch(() => {});
}
