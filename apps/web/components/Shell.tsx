"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useApp } from "./AppContext";
import { Icon } from "./Icon";
import { Sidebar } from "./Sidebar";
import { SearchDialog } from "./SearchDialog";
import { middleClick, Resizer } from "./Resizer";

export function Shell({ children }: { children: ReactNode }) {
  const { bots, sideOpen, setSideOpen, panel, panelOpen, setPanelOpen, panelMax, setPanelMax, toasts, dismissToast, setSearchOpen } = useApp();
  const hasPanel = Boolean(panel);
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape" && panelMax && !e.defaultPrevented && !document.querySelector(".dlg.open")) {
        setPanelMax(false);
        return;
      }
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "." && hasPanel) {
        e.preventDefault();
        if (e.shiftKey) {
          setPanelOpen(true);
          setPanelMax(!panelMax);
        } else setPanelOpen(!panelOpen);
      } else if (k === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (k === "b") {
        e.preventDefault();
        setSideOpen(!sideOpen);
      } else if (k === "n" && e.altKey === false && e.shiftKey === false) {
        e.preventDefault();
        setSideOpen(true);
        window.dispatchEvent(new CustomEvent("bibu:new-chat"));
      } else if (k === "j" && !e.altKey && !e.shiftKey) {
        // Quick chat with the main Bot.
        e.preventDefault();
        const main = bots.find((b) => b.primary);
        if (main) router.push(`/q/${main.id}`);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [bots, router, setSearchOpen, setSideOpen, sideOpen, hasPanel, panelOpen, setPanelOpen, panelMax, setPanelMax]);

  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  return (
    <div className={`app${sideOpen ? "" : " side-closed"}${hasPanel && panelOpen ? " panel-open" : ""}${hasPanel && panelOpen && panelMax ? " panel-max" : ""}`}>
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
        {!panelMax && <Resizer cssVar="--panel-w" storageKey="bibu.w.panel" defaultWidth={460} min={340} keepFree={460} edge="left" label="Breite der Seitenleiste ändern" />}
        <div className="panel-in" id="panel-root" />
      </aside>
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id} {...middleClick(() => dismissToast(t.id))}>
            <span>{t.text}</span>
            {t.action && <button onClick={t.action.fn}>{t.action.label}</button>}
          </div>
        ))}
      </div>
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
          <Icon name="sidebar" />
        </button>
      )}
      {children}
      <span className="spacer" />
      {right}
    </header>
  );
}
