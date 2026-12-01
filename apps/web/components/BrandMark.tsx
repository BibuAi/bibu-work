// The flat BibuWork mark: a round ball with two rounded square eyes looking up and to the right.
// Same geometry as scripts/make-logo.mjs. `inverted` draws a light ball for dark backgrounds.
export function BrandMark({ size = 24, inverted = false, className }: { size?: number; inverted?: boolean; className?: string }) {
  const ball = inverted ? "#F5F3FF" : "#17131F";
  const eye = inverted ? "#17131F" : "#FFFFFF";
  return (
    <svg className={className} viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <circle cx="50" cy="50" r="46" fill={ball} />
      <rect x="56.1" y="28.5" width="12.9" height="12.9" rx="3.4" fill={eye} transform="rotate(-8 62.6 35)" />
      <rect x="74.5" y="26.7" width="12.9" height="12.9" rx="3.4" fill={eye} transform="rotate(-8 81 33.1)" />
    </svg>
  );
}
