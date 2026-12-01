// Bot faces, the same as on the web (apps/web/lib/bibu.ts): a colour from the Bibu palette and an
// eye shape. Sizes of the eyes are factors of the logo's eye, the radius a share of it.

export type BotColor = { id: string; name: string; ball: string; eye: string };

export const BOT_COLORS: BotColor[] = [
  { id: 'ink', name: 'Tinte', ball: '#17131F', eye: '#FFFFFF' },
  { id: 'blue', name: 'Blau', ball: '#2563EB', eye: '#FFFFFF' },
  { id: 'lila', name: 'Lila', ball: '#7C3AED', eye: '#FFFFFF' },
  { id: 'mint', name: 'Minze', ball: '#10B981', eye: '#FFFFFF' },
  { id: 'coral', name: 'Koralle', ball: '#F2553F', eye: '#FFFFFF' },
  { id: 'sun', name: 'Sonne', ball: '#FFD60A', eye: '#17131F' },
];

/** The ink ball turns light in dark mode, so it stays visible on black. */
export function botColor(id: string | undefined | null, dark: boolean): BotColor {
  const c = BOT_COLORS.find((x) => x.id === id) ?? BOT_COLORS[0]!;
  return c.id === 'ink' && dark ? { ...c, ball: '#EDE9FE', eye: '#17131F' } : c;
}

export type EyeShape = { id: string; name: string; w: number; h: number; r: number };

export const EYE_SHAPES: EyeShape[] = [
  { id: 'square', name: 'Eckig', w: 1, h: 1, r: 0.26 },
  { id: 'round', name: 'Rund', w: 1, h: 1, r: 0.5 },
  { id: 'happy', name: 'Oval', w: 0.74, h: 1.2, r: 0.37 },
  { id: 'wide', name: 'Breit', w: 1.32, h: 0.64, r: 0.24 },
  { id: 'sleepy', name: 'Müde', w: 1.18, h: 0.36, r: 0.18 },
];

export const eyeShape = (id: string | undefined | null): EyeShape => EYE_SHAPES.find((e) => e.id === id) ?? EYE_SHAPES[0]!;
