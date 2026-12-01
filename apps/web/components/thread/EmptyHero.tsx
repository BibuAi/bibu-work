"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot } from "../auth/Bot";
import { caretPoint } from "@/lib/caret";

const composerInput = () => document.querySelector<HTMLTextAreaElement>(".composer textarea");

/** The start of a new chat: Bibu and a greeting. Bibu reads along while you type. */
export function EmptyHero({ title, sub }: { title: string; sub: string }) {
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
    <div className="hero">
      <Bot className="hero-bot" size={76} mood={typing ? "email" : "idle"} lookAt={lookAt} />
      <h1 className="empty-title">{title}</h1>
      <p className="empty-sub">{sub}</p>
    </div>
  );
}
