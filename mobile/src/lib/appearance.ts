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

// Whether the work steps in a chat start expanded (like "Arbeitsverlauf aufgeklappt" on the web).
const WORK_KEY = 'bibu.workOpen';
let workOpen = false;

export function workOpenDefault() {
  return workOpen;
}

export async function loadWorkOpen() {
  workOpen = (await SecureStore.getItemAsync(WORK_KEY).catch(() => null)) === '1';
  return workOpen;
}

export async function saveWorkOpen(v: boolean) {
  workOpen = v;
  await SecureStore.setItemAsync(WORK_KEY, v ? '1' : '0').catch(() => {});
}
