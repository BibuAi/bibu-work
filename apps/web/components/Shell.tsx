"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useApp } from "./AppContext";
import { Sidebar } from "./Sidebar";
import { SettingsDialog } from "./SettingsDialog";
import { SearchDialog } from "./SearchDialog";

export function Shell({ children }: { children: ReactNode }) {
  const { sideOpen, setSideOpen, panel, panelOpen, setPanelOpen, toasts, setSearchOpen } = useApp();
  const hasPanel = Boolean(panel);
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (k === "b") {
        e.preventDefault();
        setSideOpen(!sideOpen);
      } else if (k === "n" && e.altKey === false && e.shiftKey === false) {
        e.preventDefault();
        router.push("/");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router, setSearchOpen, setSideOpen, sideOpen]);

  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  return (
    <div className={`app${sideOpen ? "" : " side-closed"}${hasPanel && panelOpen ? " panel-open" : ""}`}>
      <div
        className="scrim"
        onClick={() => {
          setSideOpen(false);
          setPanelOpen(false);
        }}
      />
      <Sidebar />
      {children}
      <aside className="panel" aria-label="Seitenleiste">
        <div className="panel-in" id="panel-root" />
      </aside>
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            <span>{t.text}</span>
            {t.action && <button onClick={t.action.fn}>{t.action.label}</button>}
          </div>
        ))}
      </div>
      <SettingsDialog />
      <SearchDialog />
    </div>
  );
}

export function MainHead({ children, right }: { children?: ReactNode; right?: ReactNode }) {
  const { sideOpen, setSideOpen } = useApp();
  return (
    <header className="head">
      {!sideOpen && (
        <button className="icon-btn" onClick={() => setSideOpen(true)} aria-label="Seitenleiste öffnen" title="Seitenleiste öffnen">
          <svg className="i"><use href="#i-sidebar" /></svg>
        </button>
      )}
      {children}
      <span className="spacer" />
      {right}
    </header>
  );
}
