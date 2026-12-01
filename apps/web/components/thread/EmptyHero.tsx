"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot } from "../auth/Bot";
import { caretPoint } from "@/lib/caret";
import { botVars } from "@/lib/bibu";
import type { BotDTO } from "@/lib/types";

const composerInput = () => document.querySelector<HTMLTextAreaElement>(".composer textarea");

/** The start of a new chat: Bibu and a greeting. Bibu reads along while you type. */
export function EmptyHero({ title, sub, bot }: { title: string; sub: string; bot?: BotDTO | null }) {
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const update = () => setTyping(document.activeElement === composerInput());
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    update();
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);

  const lookAt = useCallback(() => {
    const el = composerInput();
    return el ? caretPoint(el as unknown as HTMLInputElement) : null;
  }, []);

  return (
    <div className="hero" style={botVars(bot)}>
      <Bot className="hero-bot" size={84} eyes={bot?.eyes} shape={bot?.shape} accessory={bot?.accessory} mood={typing ? "email" : "idle"} lookAt={lookAt} />
      <h1 className="empty-title">{title}</h1>
      <p className="empty-sub">{sub}</p>
    </div>
  );
}
