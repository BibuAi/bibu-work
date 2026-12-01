// Renders every BibuWork logo asset from one definition: the web icons, the iPhone app icon,
// splash, Android layers, favicon and the alternate app icons. Run from the repo root:
//   node scripts/make-logo.mjs
// The character: a round ball with two rounded square eyes, looking up and to the right.
// Keep the eye geometry in sync with apps/web/components/auth/Bot.tsx and
// mobile/src/components/bibu-logo.tsx.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// sharp is in the workspace as a dependency of Next, so load it from the pnpm store.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pnpm = path.join(root, "node_modules/.pnpm");
const sharpDir = fs.readdirSync(pnpm).find((d) => d.startsWith("sharp@"));
const sharp = createRequire(import.meta.url)(path.join(pnpm, sharpDir, "node_modules/sharp"));

const LAVENDER = "#F5F3FF";
const INK = "#17131F";

// Eyes in the 1024 box: centre, size and slant.
const EYES = [
  { cx: 594, cy: 414 },
  { cx: 714, cy: 402 },
];
const EYE = 84;
const EYE_R = 22;
const SLANT = -8;

const eyes = (fill) =>
  EYES.map(
    (e) =>
      `<rect x="${e.cx - EYE / 2}" y="${e.cy - EYE / 2}" width="${EYE}" height="${EYE}" rx="${EYE_R}" fill="${fill}" transform="rotate(${SLANT} ${e.cx} ${e.cy})"/>`,
  ).join("\n    ");

// The character in the 1024 box. `scale` shrinks it around the centre (Android safe zone).
// `cutout` punches the eyes out of the ball instead of painting them (monochrome icons).
const character = ({ scale = 1, ball = INK, eye = "#FFFFFF", cutout = false } = {}) => `
  <g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
    ${
      cutout
        ? `<mask id="m"><rect width="1024" height="1024" fill="#fff"/>${eyes("#000")}</mask>
    <circle cx="512" cy="512" r="300" fill="${ball}" mask="url(#m)"/>`
        : `<circle cx="512" cy="512" r="300" fill="${ball}"/>
    ${eyes(eye)}`
    }
  </g>`;

const svg = (body, bg = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <title>Bibu</title>
  ${bg}
  ${body}
</svg>
`;

const write = (rel, content) => fs.writeFileSync(path.join(root, rel), content);
const img = (rel) => path.join(root, "mobile/assets/images", rel);
const icons = (rel) => path.join(root, "mobile/assets/icons", rel);

// Alternate app icons: name → colours. The default icon is the lavender one.
const VARIANTS = {
  Dunkel: { bg: INK, ball: "#EDE9FE", eye: INK },
  Lila: { bg: "#7C3AED", ball: INK, eye: "#FFFFFF" },
  Weiss: { bg: "#FFFFFF", ball: "#000000", eye: "#FFFFFF" },
  Sonne: { bg: "#FFD60A", ball: INK, eye: "#FFFFFF" },
};

await (async () => {
  const square = svg(character(), `<rect width="1024" height="1024" fill="${LAVENDER}"/>`);
  const rounded = svg(character(), `<rect width="1024" height="1024" rx="224" fill="${LAVENDER}"/>`);
  write("assets/logo.svg", square);
  write("assets/icon.svg", rounded);
  write("apps/web/public/icon.svg", rounded);

  // iOS icon: full bleed, no transparency.
  await sharp(Buffer.from(square)).flatten({ background: LAVENDER }).removeAlpha().png().toFile(img("icon.png"));
  await sharp(Buffer.from(svg(character({ scale: 0.9 })))).resize(512, 512).png().toFile(img("splash-icon.png"));
  // Dark mode splash: the light ball with dark eyes, like Bibu in the app's dark mode.
  await sharp(Buffer.from(svg(character({ scale: 0.9, ball: "#EDE9FE", eye: INK })))).resize(512, 512).png().toFile(img("splash-icon-dark.png"));
  // Android adaptive icon: foreground inside the safe zone, lavender background, monochrome silhouette.
  await sharp(Buffer.from(svg(character({ scale: 0.62 })))).resize(512, 512).png().toFile(img("android-icon-foreground.png"));
  await sharp({ create: { width: 512, height: 512, channels: 3, background: LAVENDER } }).png().toFile(img("android-icon-background.png"));
  await sharp(Buffer.from(svg(character({ scale: 0.62, ball: "#000000", cutout: true })))).resize(512, 512).png().toFile(img("android-icon-monochrome.png"));
  await sharp(Buffer.from(rounded)).resize(48, 48).png().toFile(img("favicon.png"));

  for (const [name, c] of Object.entries(VARIANTS)) {
    const full = svg(character({ ball: c.ball, eye: c.eye }), `<rect width="1024" height="1024" fill="${c.bg}"/>`);
    await sharp(Buffer.from(full)).flatten({ background: c.bg }).removeAlpha().png().toFile(icons(`${name.toLowerCase()}.png`));
    await sharp(Buffer.from(svg(character({ scale: 0.62, ball: c.ball, eye: c.eye })))).resize(512, 512).png().toFile(icons(`${name.toLowerCase()}-android.png`));
  }
  // Small previews for the icon picker in the app, including the default.
  const all = { Standard: { bg: LAVENDER, ball: INK, eye: "#FFFFFF" }, ...VARIANTS };
  for (const [name, c] of Object.entries(all)) {
    const full = svg(character({ ball: c.ball, eye: c.eye }), `<rect width="1024" height="1024" fill="${c.bg}"/>`);
    await sharp(Buffer.from(full)).resize(180, 180).flatten({ background: c.bg }).removeAlpha().png().toFile(icons(`preview-${name.toLowerCase()}.png`));
  }
  console.log("Logo assets written.");
})();
