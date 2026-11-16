"use client";

import type { ReactNode } from "react";
import type { PermissionMode } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";

const OPTIONS: Array<{ id: PermissionMode; label: string; icon: IconName; hint: string }> = [
  { id: "text", label: "Text", icon: "file", hint: "Web lesen und Dateien im Projekt" },
  { id: "browser", label: "Browser", icon: "globe", hint: "Zusätzlich Browser und Verbindungen" },
  { id: "full", label: "Voll", icon: "terminal", hint: "Zusätzlich Shell in der Box und Plugins" },
];

export function PermissionDock({ mode, onChange, disabled, extra }: { mode: PermissionMode; onChange: (m: PermissionMode) => void; disabled?: boolean; extra?: ReactNode }) {
  const current = OPTIONS.find((o) => o.id === mode) ?? OPTIONS[0];
  return (
    <div className="perm-dock" role="radiogroup" aria-label="Berechtigung für diesen Thread">
      <span className="perm-ic"><Icon name="shield" /></span>
      <span className="perm-text">
        <span className="perm-t">Berechtigung</span>
        <span className="perm-s" key={current?.id}>{current?.hint}</span>
      </span>
      <span className="perm-seg" data-m={mode}>
        {OPTIONS.map((o) => (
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
