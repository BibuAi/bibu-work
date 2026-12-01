// How a Bot looks: the body shape and an accessory, drawn in a 100 × 100 box (the logo's frame:
// eyes at (62.6, 35) and (81, 33.1)). Web (SVG) and the iPhone app (react-native-svg) draw the same
// paths; keep mobile/src/lib/botshapes.ts in sync.

export type BotShapeId = "ball" | "cube" | "capsule" | "blob" | "egg";
export type BotAccessoryId = "none" | "antenna" | "cap" | "crown" | "headphones" | "sprout" | "bow";

export const BOT_SHAPES: Array<{ id: BotShapeId; name: string; d: string }> = [
  { id: "ball", name: "Kugel", d: "M4 50A46 46 0 1 1 96 50A46 46 0 1 1 4 50Z" },
  { id: "cube", name: "Würfel", d: "M30 6H70A24 24 0 0 1 94 30V70A24 24 0 0 1 70 94H30A24 24 0 0 1 6 70V30A24 24 0 0 1 30 6Z" },
  { id: "capsule", name: "Kapsel", d: "M38 13H62A37 37 0 0 1 62 87H38A37 37 0 0 1 38 13Z" },
  { id: "blob", name: "Klecks", d: "M52 4C76 3 96 20 95 46C94 72 79 95 51 95C24 95 5 79 5 53C5 27 26 5 52 4Z" },
  { id: "egg", name: "Ei", d: "M50 3C76 3 93 31 93 58C93 82 74 97 50 97C26 97 7 82 7 58C7 31 24 3 50 3Z" },
];

/** One piece of an accessory: a filled or stroked path. "body" means the Bot's own colour. */
export type AccessoryPiece = { d: string; fill?: string; stroke?: string; width?: number };

export const BOT_ACCESSORIES: Array<{ id: BotAccessoryId; name: string; pieces: AccessoryPiece[] }> = [
  { id: "none", name: "Nichts", pieces: [] },
  {
    id: "antenna",
    name: "Antenne",
    pieces: [
      { d: "M50 19V6", stroke: "body", width: 3.5 },
      { d: "M45 6A5 5 0 1 1 55 6A5 5 0 1 1 45 6Z", fill: "#F2553F" },
    ],
  },
  {
    id: "cap",
    name: "Kappe",
    pieces: [
      { d: "M26 31C27 17 39 10 52 10C66 10 77 17 78 31Z", fill: "#F2553F" },
      { d: "M58 30H92C94 33 92 37 88 37H58Z", fill: "#C93A28" },
      { d: "M49 10A3 3 0 1 1 55 10A3 3 0 1 1 49 10Z", fill: "#C93A28" },
    ],
  },
  { id: "crown", name: "Krone", pieces: [{ d: "M31 22L33 5L42 14L50 2L58 14L67 5L69 22Z", fill: "#FFC53D" }, { d: "M31 22H69V25H31Z", fill: "#E5A512" }] },
  {
    id: "headphones",
    name: "Kopfhörer",
    pieces: [
      { d: "M17 56C17 27 32 13 50 13C68 13 83 27 83 56", stroke: "#2B2838", width: 6 },
      { d: "M6 50A6 6 0 0 1 12 44H18V74H12A6 6 0 0 1 6 68Z", fill: "#2B2838" },
      { d: "M94 50A6 6 0 0 0 88 44H82V74H88A6 6 0 0 0 94 68Z", fill: "#2B2838" },
    ],
  },
  {
    id: "sprout",
    name: "Spross",
    pieces: [
      { d: "M50 20C50 14 50 10 51 6", stroke: "#0E9F6E", width: 3 },
      { d: "M51 10C44 3 36 4 33 9C39 14 46 14 51 10Z", fill: "#10B981" },
      { d: "M51 9C57 1 66 1 69 6C64 11 56 12 51 9Z", fill: "#34D399" },
    ],
  },
  {
    id: "bow",
    name: "Schleife",
    pieces: [
      { d: "M71 15L57 6V24Z", fill: "#EE7FAC" },
      { d: "M71 15L85 6V24Z", fill: "#EE7FAC" },
      { d: "M67 15A4 4 0 1 1 75 15A4 4 0 1 1 67 15Z", fill: "#D85C8E" },
    ],
  },
];

/** With an accessory the body shrinks a little so both fit the box. */
export const ACCESSORY_FRAME = "translate(8 14) scale(0.84)";

export const botShape = (id: string | null | undefined) => BOT_SHAPES.find((s) => s.id === id) ?? BOT_SHAPES[0]!;
export const botAccessory = (id: string | null | undefined) => BOT_ACCESSORIES.find((a) => a.id === id) ?? BOT_ACCESSORIES[0]!;
