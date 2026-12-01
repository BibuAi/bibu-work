import type { CSSProperties } from "react";

// Bibu's colour, chosen in Settings › Darstellung. Applied as CSS variables (--bibu-ball,
// --bibu-eye) on the root, which the logo mark and the animated bot read. The names match the
// app icons of the iPhone app where they exist.
export type BibuColor = { id: string; name: string; ball: string; eye: string };

export const BIBU_COLORS: BibuColor[] = [
  // Ink turns light in dark mode (see app/theme.css), so the Bot stays visible on black.
  { id: "ink", name: "Tinte", ball: "var(--ink-ball, #17131F)", eye: "var(--ink-eye, #FFFFFF)" },
  { id: "blue", name: "Blau", ball: "#2563EB", eye: "#FFFFFF" },
  { id: "lila", name: "Lila", ball: "#7C3AED", eye: "#FFFFFF" },
  { id: "mint", name: "Minze", ball: "#10B981", eye: "#FFFFFF" },
  { id: "coral", name: "Koralle", ball: "#F2553F", eye: "#FFFFFF" },
  { id: "sun", name: "Sonne", ball: "#FFD60A", eye: "#17131F" },
];

export const bibuColor = (id: string | undefined): BibuColor => BIBU_COLORS.find((c) => c.id === id) ?? BIBU_COLORS[0]!;

export function applyBibu(id: string | undefined, motion: boolean) {
  const c = bibuColor(id);
  const root = document.documentElement;
  root.style.setProperty("--bibu-ball", c.ball);
  root.style.setProperty("--bibu-eye", c.eye);
  if (motion) delete root.dataset.bibuStill;
  else root.dataset.bibuStill = "1";
}

// Bots: every Bot has a colour from BIBU_COLORS and an eye shape. Sizes are factors of the
// standard eye (the logo's rounded square), the radius is a share of the eye size.
export type EyeShape = { id: "square" | "round" | "wide" | "sleepy" | "happy"; name: string; w: number; h: number; r: number };

export const EYE_SHAPES: EyeShape[] = [
  { id: "square", name: "Eckig", w: 1, h: 1, r: 0.26 },
  { id: "round", name: "Rund", w: 1, h: 1, r: 0.5 },
  { id: "happy", name: "Oval", w: 0.74, h: 1.2, r: 0.37 },
  { id: "wide", name: "Breit", w: 1.32, h: 0.64, r: 0.24 },
  { id: "sleepy", name: "Müde", w: 1.18, h: 0.36, r: 0.18 },
];

export const eyeShape = (id: string | undefined): EyeShape => EYE_SHAPES.find((e) => e.id === id) ?? EYE_SHAPES[0]!;

/** CSS variables that colour a Bot (the logo mark and the animated Bot read them). */
export function botVars(bot: { color: string } | null | undefined): CSSProperties {
  if (!bot) return {};
  const c = bibuColor(bot.color);
  return { "--bibu-ball": c.ball, "--bibu-eye": c.eye } as CSSProperties;
}
