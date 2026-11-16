"use client";

import { useState } from "react";
import type { PermissionMode } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "../Icon";
import { Menu, type MenuItem } from "../ui";
import { ThreadPolicyDialog } from "./ThreadPolicy";

const OPTIONS: Array<{ id: PermissionMode; label: string; icon: IconName; hint: string }> = [
  { id: "text", label: "Text", icon: "file", hint: "Web lesen und Dateien im Projekt" },
  { id: "browser", label: "Browser", icon: "globe", hint: "Zusätzlich Browser und Verbindungen" },
  { id: "full", label: "Voll", icon: "terminal", hint: "Zusätzlich Shell in der Box und Plugins" },
  { id: "screen", label: "Bildschirm", icon: "monitor", hint: "Maus und Tastatur auf einem Desktop, jede Sitzung mit Freigabe" },
];

export function PermissionPicker({ mode, onChange, disabled, screen, threadId }: { mode: PermissionMode; onChange: (m: PermissionMode) => void; disabled?: boolean; screen: boolean; threadId: string | null }) {
  const [policyOpen, setPolicyOpen] = useState(false);
  const options = OPTIONS.filter((o) => o.id !== "screen" || screen || mode === "screen");
  const current = options.find((o) => o.id === mode) ?? OPTIONS[0];
  const items: MenuItem[] = [
    { heading: "Berechtigung für diesen Thread" },
    ...options.map<MenuItem>((o) => ({ label: o.label, icon: o.icon, sub: o.hint, checked: o.id === mode, onClick: () => onChange(o.id) })),
    ...(threadId ? [{ sep: true as const }, { label: "Freigaben und Netz", icon: "keys" as const, sub: "Regeln, Netz der Box, dauerhaft erlaubt", onClick: () => setPolicyOpen(true) }] : []),
  ];
  return (
    <>
      <Menu
        dir="up"
        className="perm-menu"
        items={items}
        trigger={({ onClick, open }) => (
          <button className="perm-chip" data-level={current?.id} onClick={onClick} disabled={disabled} aria-haspopup="menu" aria-expanded={open} title={current ? `Berechtigung: ${current.label}. ${current.hint}` : "Berechtigung"}>
            <Icon name={current?.icon ?? "shield"} />
            <span>{current?.label}</span>
            <Icon name="chev" className="perm-chev" />
          </button>
        )}
      />
      {threadId && <ThreadPolicyDialog threadId={threadId} open={policyOpen} onClose={() => setPolicyOpen(false)} />}
    </>
  );
}
