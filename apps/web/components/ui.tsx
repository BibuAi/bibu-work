"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import type { IconName } from "@/lib/icons";

export type MenuItem =
  | { label: string; icon?: IconName; sub?: string; danger?: boolean; checked?: boolean; onClick: () => void }
  | { sep: true }
  | { heading: string };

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
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className={`pop${className ? ` ${className}` : ""}`} ref={ref}>
      <div className={`menu ${dir} ${align}${open ? " open" : ""}`} role="menu" style={align === "left" && dir === "down" ? { left: 0 } : undefined}>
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
                setOpen(false);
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
      </div>
      {trigger({ onClick: (e) => { e.stopPropagation(); setOpen((o) => !o); }, open })}
    </div>
  );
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
