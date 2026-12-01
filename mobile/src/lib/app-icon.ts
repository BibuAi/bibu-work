// Alternate app icons (expo-alternate-app-icons). The native module only exists in the installed
// app (built from the IPA workflow), not in Expo Go, so everything here degrades gracefully.

export type AppIconName = 'Dunkel' | 'Lila' | 'Weiss' | 'Sonne';

export const APP_ICONS: { name: AppIconName | null; label: string; preview: number }[] = [
  { name: null, label: 'Standard', preview: require('../../assets/icons/preview-standard.png') },
  { name: 'Dunkel', label: 'Dunkel', preview: require('../../assets/icons/preview-dunkel.png') },
  { name: 'Lila', label: 'Lila', preview: require('../../assets/icons/preview-lila.png') },
  { name: 'Weiss', label: 'Weiß', preview: require('../../assets/icons/preview-weiss.png') },
  { name: 'Sonne', label: 'Sonne', preview: require('../../assets/icons/preview-sonne.png') },
];

type Module = {
  supportsAlternateIcons: boolean;
  getAppIconName: () => string | null;
  setAlternateAppIcon: (name: string | null) => Promise<string | null>;
};

let mod: Module | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mod = require('expo-alternate-app-icons') as Module;
} catch {
  mod = null;
}

export function iconsSupported(): boolean {
  try {
    return !!mod?.supportsAlternateIcons;
  } catch {
    return false;
  }
}

export function currentIcon(): AppIconName | null {
  try {
    return (mod?.getAppIconName() as AppIconName | null) ?? null;
  } catch {
    return null;
  }
}

/** iOS shows its own short confirmation alert after the change. */
export async function setIcon(name: AppIconName | null) {
  if (!mod) throw new Error('Das App-Icon lässt sich nur in der installierten App ändern, nicht in Expo Go.');
  await mod.setAlternateAppIcon(name);
}
