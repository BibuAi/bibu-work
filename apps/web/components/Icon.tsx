import { icons, type IconName } from "@/lib/icons";

export function Icon({ name, className }: { name: IconName; className?: string }) {
  const Glyph = icons[name];
  return <Glyph className={`i${className ? ` ${className}` : ""}`} strokeWidth={1.75} aria-hidden="true" focusable="false" />;
}
