"use client";

import type { ReactNode } from "react";
import type { PermissionMode } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";

const OPTIONS: Array<{ id: PermissionMode; label: string; icon: IconName; hint: string }> = [
  { id: "text", label: "Text", icon: "file", hint: "Web lesen und Dateien im Projekt" },
  { id: "browser", label: "Browser", icon: "globe", hint: "Zusätzlich Browser und Verbindungen" },
  { id: "full", label: "Voll", icon: "terminal", hint: "Zusätzlich Shell in der Box und Plugins" },
  { id: "screen", label: "Bildschirm", icon: "monitor", hint: "Zusätzlich Maus und Tastatur auf einem Desktop, jede Sitzung nur mit Freigabe" },
];

export function PermissionDock({ mode, onChange, disabled, extra, screen }: { mode: PermissionMode; onChange: (m: PermissionMode) => void; disabled?: boolean; extra?: ReactNode; screen?: boolean }) {
  const options = OPTIONS.filter((o) => o.id !== "screen" || screen || mode === "screen");
  const current = options.find((o) => o.id === mode) ?? options[0];
  const index = Math.max(0, options.findIndex((o) => o.id === mode));
  return (
    <div className="perm-dock" role="radiogroup" aria-label="Berechtigung für diesen Thread">
      <span className="perm-ic"><Icon name="shield" /></span>
      <span className="perm-text">
        <span className="perm-t">Berechtigung</span>
        <span className="perm-s" key={current?.id}>{current?.hint}</span>
      </span>
      <span className="perm-seg" style={{ ["--n" as string]: options.length, ["--i" as string]: index }}>
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={mode === o.id} disabled={disabled} onClick={() => onChange(o.id)}>
            <Icon name={o.icon} />
            {o.label}
          </button>
        ))}
      </span>
      {extra}
    </div>
  );
}
