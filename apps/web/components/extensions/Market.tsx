"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function useSearch<T>(load: (q: string) => Promise<T>, query: string): { data: T | null; error: string | null; loading: boolean } {
  const debounced = useDebounced(query.trim(), 300);
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    loadRef.current(debounced).then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (err: unknown) => alive && setState({ data: null, error: err instanceof Error ? err.message : String(err), loading: false }),
    );
    return () => {
      alive = false;
    };
  }, [debounced]);
  return state;
}

export function SearchBox({ value, onChange, placeholder, busy }: { value: string; onChange: (v: string) => void; placeholder: string; busy: boolean }) {
  return (
    <label className="mk-search">
      <Icon name="search" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {busy ? <span className="spin" /> : value ? (
        <button type="button" className="icon-btn sm" onClick={() => onChange("")} aria-label="Suche leeren"><Icon name="x" /></button>
      ) : null}
    </label>
  );
}

export type InstallState = "idle" | "busy" | "done" | "blocked";

export function InstallButton({ state, label, doneLabel, blockedLabel, onClick }: { state: InstallState; label: string; doneLabel: string; blockedLabel: string; onClick: () => void }) {
  if (state === "done") return <span className="mk-done"><Icon name="check" />{doneLabel}</span>;
  if (state === "blocked") return <span className="mk-blocked">{blockedLabel}</span>;
  return (
    <button
      type="button"
      className={`btn solid sm mk-install${state === "busy" ? " busy" : ""}`}
      disabled={state === "busy"}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {state === "busy" ? <span className="spin" /> : <Icon name="download" />}
      {state === "busy" ? "Installiert …" : label}
    </button>
  );
}

export function MarketCard({ icon, title, sub, body, meta, action, onOpen, tone }: { icon: IconName; title: string; sub: string; body?: string; meta?: ReactNode; action: ReactNode; onOpen?: () => void; tone?: "accent" | "plug" }) {
  return (
    <div className="mk-card" role={onOpen ? "button" : undefined} tabIndex={onOpen ? 0 : undefined} onClick={onOpen} onKeyDown={(e) => onOpen && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}>
      <div className="mk-top">
        <span className="mk-ic" data-tone={tone}><Icon name={icon} /></span>
        <span className="mk-titles">
          <span className="mk-title">{title}</span>
          <span className="mk-sub">{sub}</span>
        </span>
      </div>
      {body && <p className="mk-body">{body}</p>}
      <div className="mk-foot">
        <span className="mk-meta">{meta}</span>
        {action}
      </div>
    </div>
  );
}

export function MarketGrid({ children, loading, empty, error }: { children: ReactNode; loading: boolean; empty: boolean; error: string | null }) {
  if (error) return <div className="pg-empty">{error}</div>;
  if (loading && empty) {
    return (
      <div className="mk-grid">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="mk-card sk" />)}
      </div>
    );
  }
  if (empty) return <div className="pg-empty">Nichts gefunden.</div>;
  return <div className={`mk-grid${loading ? " dim" : ""}`}>{children}</div>;
}

export function SubTabs<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string, number | null]>; onChange: (v: T) => void }) {
  return (
    <div className="mk-sub-tabs" role="tablist">
      {options.map(([v, label, count]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}>
          {label}
          {count !== null && <span className="mk-count">{count}</span>}
        </button>
      ))}
    </div>
  );
}

const one = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

export function installs(n: number): string {
  if (n >= 1_000_000) return `${one.format(n / 1_000_000)} Mio. Installationen`;
  if (n >= 10_000) return `${Math.round(n / 1000)} Tsd. Installationen`;
  return `${one.format(n)} Installationen`;
}
