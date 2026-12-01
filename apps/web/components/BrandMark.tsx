import { ACCESSORY_FRAME, botAccessory, botShape } from "@bibu/shared";
import { eyeShape } from "@/lib/bibu";

// The flat BibuWork mark: a body (a ball in the logo; Bots can have other shapes) with two eyes
// looking up and to the right, and an optional accessory. Same geometry as scripts/make-logo.mjs.
// `inverted` draws a light body for dark backgrounds. Without explicit colours it follows the
// colour chosen in the settings (--bibu-ball/--bibu-eye), or the Bot's colour set on a parent.
const EYE = 12.9;
const CENTERS: Array<[number, number]> = [
  [62.6, 35],
  [81, 33.1],
];

export function BrandMark({
  size = 24,
  inverted = false,
  ball: ballColor,
  eye: eyeColor,
  eyes,
  shape,
  accessory,
  className,
}: {
  size?: number;
  inverted?: boolean;
  ball?: string;
  eye?: string;
  eyes?: string;
  shape?: string;
  accessory?: string;
  className?: string;
}) {
  const ball = ballColor ?? (inverted ? "#F5F3FF" : "var(--bibu-ball, #17131F)");
  const eye = eyeColor ?? (inverted ? "#17131F" : "var(--bibu-eye, #FFFFFF)");
  const e = eyeShape(eyes);
  const w = EYE * e.w;
  const h = EYE * e.h;
  const r = EYE * e.r;
  const acc = botAccessory(accessory);
  const body = botShape(shape);
  return (
    <svg className={className} viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <g transform={acc.pieces.length ? ACCESSORY_FRAME : undefined}>
        {acc.id === "headphones" && acc.pieces.slice(0, 1).map((p) => <path key={p.d} d={p.d} fill="none" stroke={p.stroke} strokeWidth={p.width} strokeLinecap="round" />)}
        <path d={body.d} style={{ fill: ball }} />
        {CENTERS.map(([cx, cy]) => (
          <rect key={cx} x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={Math.min(r, w / 2, h / 2)} style={{ fill: eye }} transform={`rotate(-8 ${cx} ${cy})`} />
        ))}
      </g>
      {acc.pieces.map((p, i) =>
        acc.id === "headphones" && i === 0 ? null : (
          <path
            key={p.d}
            d={p.d}
            transform={acc.id === "headphones" ? ACCESSORY_FRAME : undefined}
            style={{ fill: p.fill === "body" ? ball : (p.fill ?? "none"), stroke: p.stroke === "body" ? ball : p.stroke }}
            strokeWidth={p.width}
            strokeLinecap="round"
          />
        ),
      )}
    </svg>
  );
}
