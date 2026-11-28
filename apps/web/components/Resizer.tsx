"use client";

import { useEffect, useRef, type MouseEvent, type WheelEvent } from "react";

type Props = {
  /** CSS Variable auf :root, die die Breite hält, zum Beispiel --panel-w. */
  cssVar: string;
  storageKey: string;
  defaultWidth: number;
  min: number;
  /** Wie viel Platz rechts oder links mindestens frei bleiben muss. */
  keepFree: number;
  /** Auf welcher Seite des Bereichs der Griff sitzt. */
  edge: "left" | "right";
  label: string;
};

function read(key: string): number | null {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function write(key: string, v: number | null): void {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(Math.round(v)));
  } catch {
    // privater Modus, dann nur für diese Sitzung
  }
}

/**
 * Griff zum Ziehen der Breite einer Seitenleiste. Doppelklick setzt zurück,
 * Pfeiltasten verschieben in Schritten, die Breite bleibt pro Browser gespeichert.
 */
export function Resizer({ cssVar, storageKey, defaultWidth, min, keepFree, edge, label }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  const clamp = (w: number) => Math.round(Math.max(min, Math.min(w, window.innerWidth - keepFree)));
  const apply = (w: number) => document.documentElement.style.setProperty(cssVar, `${w}px`);
  const current = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(cssVar)) || defaultWidth;

  useEffect(() => {
    const saved = read(storageKey);
    if (saved) apply(clamp(saved));
    const onResize = () => {
      const w = current();
      const c = clamp(w);
      if (c !== w) apply(c);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div
      ref={ref}
      className={`resizer ${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={`${label}. Doppelklick setzt zurück.`}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const startX = e.clientX;
        const startW = current();
        const root = document.documentElement;
        root.classList.add("resizing");
        let last = startW;
        const move = (ev: PointerEvent) => {
          const dx = ev.clientX - startX;
          last = clamp(edge === "left" ? startW - dx : startW + dx);
          apply(last);
        };
        const up = () => {
          root.classList.remove("resizing");
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", up);
          write(storageKey, last);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
      }}
      onDoubleClick={() => {
        apply(clamp(defaultWidth));
        write(storageKey, null);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const step = e.shiftKey ? 64 : 16;
        const grow = (e.key === "ArrowLeft") === (edge === "left");
        const w = clamp(current() + (grow ? step : -step));
        apply(w);
        write(storageKey, w);
      }}
    />
  );
}

/** Mittelklick (Mausrad) wie im Browser: schließt Tabs, Chips und Hinweise. */
export function middleClick(fn: () => void) {
  return {
    onMouseDown: (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    },
    onAuxClick: (e: MouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      fn();
    },
  };
}

/** Mausrad über einer waagerechten Leiste scrollt seitwärts. */
export function wheelSideways(e: WheelEvent<HTMLElement>): void {
  const el = e.currentTarget;
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
  el.scrollLeft += e.deltaY;
}
