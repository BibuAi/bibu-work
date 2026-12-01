"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import type { IconName } from "@/lib/icons";

export type MenuItem =
  | { label: string; icon?: IconName; sub?: string; danger?: boolean; checked?: boolean; onClick: () => void }
  | { sep: true }
  | { heading: string };

type Anchor = { left: number; top: number; right: number; bottom: number } | { x: number; y: number };

function MenuItems({ items, onPick }: { items: MenuItem[]; onPick: () => void }) {
  return (
    <>
      {items.map((it, i) =>
        "sep" in it ? (
          <div key={i} className="menu-sep" />
        ) : "heading" in it ? (
          <div key={i} className="menu-label">{it.heading}</div>
        ) : (
          <button
            key={i}
            className={`menu-item${it.icon ? " file" : ""}${it.danger ? " danger" : ""}${it.checked ? " on" : ""}`}
            role={it.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={it.checked === undefined ? undefined : it.checked}
            onClick={() => {
              onPick();
              it.onClick();
            }}
          >
            {it.icon ? <Icon name={it.icon} /> : <Icon name="check" />}
            <span className="grow">
              <span>{it.label}</span>
              {it.sub && <span className="menu-sub">{it.sub}</span>}
            </span>
            {it.icon && it.checked && <Icon name="check" className="menu-check" />}
          </button>
        ),
      )}
    </>
  );
}

/** A menu rendered into document.body with fixed positioning, so no container can clip it.
 *  It opens below (or above) its anchor, flips when there is no room and stays on screen. */
export function FloatingMenu({
  items,
  anchor,
  dir = "down",
  align = "left",
  onClose,
  ignore,
}: {
  items: MenuItem[];
  anchor: Anchor;
  dir?: "up" | "down";
  align?: "left" | "right";
  onClose: () => void;
  ignore?: React.RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const m = 8;
    let left: number;
    let top: number;
    if ("x" in anchor) {
      left = anchor.x;
      top = anchor.y + h > window.innerHeight - m ? anchor.y - h : anchor.y;
    } else {
      left = align === "right" ? anchor.right - w : anchor.left;
      const below = anchor.bottom + 6;
      const above = anchor.top - h - 6;
      top = dir === "up" ? (above < m ? below : above) : below + h > window.innerHeight - m && above >= m ? above : below;
    }
    setPos({ left: Math.min(Math.max(m, left), window.innerWidth - w - m), top: Math.min(Math.max(m, top), window.innerHeight - h - m) });
  }, [anchor, dir, align]);
  useEffect(() => {
    const inside = (t: EventTarget | null) => t instanceof Node && (ref.current?.contains(t) || ignore?.current?.contains(t));
    const down = (e: MouseEvent) => !inside(e.target) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const scroll = (e: Event) => !inside(e.target) && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose, ignore]);
  return createPortal(
    <div ref={ref} className="menu floating" role="menu" style={pos ?? { left: -9999, top: -9999, visibility: "hidden" }} onContextMenu={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      <MenuItems items={items} onPick={onClose} />
    </div>,
    document.body,
  );
}

export function Menu({
  items,
  trigger,
  align = "left",
  dir = "down",
  className,
}: {
  items: MenuItem[];
  trigger: (props: { onClick: (e: React.MouseEvent) => void; open: boolean }) => ReactNode;
  align?: "left" | "right";
  dir?: "up" | "down";
  className?: string;
}) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setAnchor(null), []);
  return (
    <div className={`pop${className ? ` ${className}` : ""}`} ref={ref}>
      {anchor && <FloatingMenu items={items} anchor={anchor} dir={dir} align={align} onClose={close} ignore={ref} />}
      {trigger({
        onClick: (e) => {
          e.stopPropagation();
          const r = ref.current?.getBoundingClientRect();
          setAnchor((a) => (a || !r ? null : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
        },
        open: anchor !== null,
      })}
    </div>
  );
}

/** Right click menus: `open(e, items)` in onContextMenu, render `node` somewhere. */
export function useContextMenu() {
  const [state, setState] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const close = useCallback(() => setState(null), []);
  const open = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setState({ x: e.clientX, y: e.clientY, items });
  }, []);
  const anchor = useMemo(() => (state ? { x: state.x, y: state.y } : null), [state]);
  const node = state && anchor ? <FloatingMenu items={state.items} anchor={anchor} onClose={close} /> : null;
  return { open, node };
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  width = 520,
  tall,
  top,
}: {
  open: boolean;
  title?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  tall?: boolean;
  top?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className={`dlg open${top ? " top" : ""}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dlg-card${tall ? " tall" : ""}`} role="dialog" aria-modal="true" style={{ ["--w" as string]: `${width}px` }}>
        {title !== undefined && (
          <div className="dlg-head">
            <div className="dlg-title">{title}</div>
            <button className="icon-btn" onClick={onClose} aria-label="Schließen" title="Schließen"><Icon name="x" /></button>
          </div>
        )}
        {children}
        {footer && <div className="dlg-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className="sw" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <span className="seg">
      {options.map(([v, l]) => (
        <button key={v} aria-pressed={value === v} onClick={() => onChange(v)} type="button">{l}</button>
      ))}
    </span>
  );
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="pg-tabs" role="tablist">
      {options.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="pg-head">
      <div>
        <h2>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="pg-act">{actions}</div>}
    </div>
  );
}

export function Row({ main, sub, right }: { main: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="pg-row">
      <div className="pg-main">
        <div className="pg-t">{main}</div>
        {sub !== undefined && <div className="pg-sub">{sub}</div>}
      </div>
      {right !== undefined && <div className="pg-right">{right}</div>}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="fld-l">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="pg-empty">{children}</div>;
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <div className="page">
      <div className="pg-in enter">{children}</div>
    </div>
  );
}

export function useConfirm() {
  const [state, setState] = useState<{ title: string; text: string; ok: string; fn: () => void } | null>(null);
  const node = (
    <Dialog
      open={Boolean(state)}
      title={state?.title}
      onClose={() => setState(null)}
      width={440}
      footer={
        <>
          <button className="btn ghost" onClick={() => setState(null)}>Abbrechen</button>
          <button
            className="btn solid danger"
            onClick={() => {
              state?.fn();
              setState(null);
            }}
          >
            {state?.ok}
          </button>
        </>
      }
    >
      <div className="dlg-body"><p className="dlg-sub">{state?.text}</p></div>
    </Dialog>
  );
  return { confirm: (title: string, text: string, ok: string, fn: () => void) => setState({ title, text, ok, fn }), node };
}
