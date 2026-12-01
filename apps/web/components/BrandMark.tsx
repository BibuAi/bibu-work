import { eyeShape } from "@/lib/bibu";

// The flat BibuWork mark: a round ball with two eyes looking up and to the right (rounded squares
// in the logo; Bots can have other eye shapes). Same geometry as scripts/make-logo.mjs. `inverted`
// draws a light ball for dark backgrounds. Without explicit colours it follows the colour chosen
// in the settings (--bibu-ball/--bibu-eye), or the Bot's colour set on a parent.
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
  className,
}: {
  size?: number;
  inverted?: boolean;
  ball?: string;
  eye?: string;
  eyes?: string;
  className?: string;
}) {
  const ball = ballColor ?? (inverted ? "#F5F3FF" : "var(--bibu-ball, #17131F)");
  const eye = eyeColor ?? (inverted ? "#17131F" : "var(--bibu-eye, #FFFFFF)");
  const shape = eyeShape(eyes);
  const w = EYE * shape.w;
  const h = EYE * shape.h;
  const r = EYE * shape.r;
  return (
    <svg className={className} viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <circle cx="50" cy="50" r="46" style={{ fill: ball }} />
      {CENTERS.map(([cx, cy]) => (
        <rect key={cx} x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={Math.min(r, w / 2, h / 2)} style={{ fill: eye }} transform={`rotate(-8 ${cx} ${cy})`} />
      ))}
    </svg>
  );
}
