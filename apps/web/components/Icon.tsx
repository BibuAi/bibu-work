import type { IconName } from "@/lib/icons";

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={`i${className ? ` ${className}` : ""}`} aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}
