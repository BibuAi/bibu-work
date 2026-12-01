import type { BotDTO } from "@bibu/shared";
import { bibuColor } from "@/lib/bibu";
import { BrandMark } from "./BrandMark";

/** A Bot's face: its ball in its colour with its eyes. */
export function BotAvatar({ bot, size = 22, className }: { bot: (Pick<BotDTO, "color" | "eyes"> & Partial<Pick<BotDTO, "shape" | "accessory">>) | null | undefined; size?: number; className?: string }) {
  const c = bibuColor(bot?.color);
  return <BrandMark size={size} ball={c.ball} eye={c.eye} eyes={bot?.eyes} shape={bot?.shape} accessory={bot?.accessory} className={`bot-av${className ? ` ${className}` : ""}`} />;
}

/** Several Bots of a chat, overlapping a little. */
export function BotStack({ bots, size = 20, max = 3 }: { bots: Array<Pick<BotDTO, "id" | "color" | "eyes"> & Partial<Pick<BotDTO, "shape" | "accessory">>>; size?: number; max?: number }) {
  const shown = bots.slice(0, max);
  return (
    <span className="bot-stack" style={{ height: size }}>
      {shown.map((b, i) => (
        <span key={b.id} className="bot-stack-i" style={{ zIndex: max - i, marginLeft: i ? -size * 0.38 : 0 }}>
          <BotAvatar bot={b} size={size} />
        </span>
      ))}
      {bots.length > max && <span className="bot-stack-more">+{bots.length - max}</span>}
    </span>
  );
}
