// Bibu's colour, chosen in Settings › Darstellung. Applied as CSS variables (--bibu-ball,
// --bibu-eye) on the root, which the logo mark and the animated bot read. The names match the
// app icons of the iPhone app where they exist.
export type BibuColor = { id: string; name: string; ball: string; eye: string };

export const BIBU_COLORS: BibuColor[] = [
  { id: "ink", name: "Tinte", ball: "#17131F", eye: "#FFFFFF" },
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
