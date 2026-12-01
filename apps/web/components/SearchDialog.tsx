"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { get } from "@/lib/api";
import type { ThreadDTO } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { useApp } from "./AppContext";
import { Dialog } from "./ui";
import { Icon } from "./Icon";

type Item = { group: string; icon: IconName; title: string; sub: string; run: () => void };

export function SearchDialog() {
  const { searchOpen, setSearchOpen, threads, projects, openSettings } = useApp();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState<{ threads: ThreadDTO[]; projects: Array<{ id: string; name: string }> } | null>(null);
  const [sel, setSel] = useState(0);

  useEffect(() => {
    if (!searchOpen) {
      setQ("");
      setRemote(null);
      setSel(0);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!q.trim()) return setRemote(null);
    const t = setTimeout(() => {
      get<{ threads: ThreadDTO[]; projects: Array<{ id: string; name: string }> }>(`/search?q=${encodeURIComponent(q)}`).then(setRemote, () => undefined);
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const close = () => setSearchOpen(false);
  const go = (href: string) => () => {
    router.push(href);
    close();
  };

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    const pName = (id: string | null) => projects.find((p) => p.id === id)?.name ?? "";
    const ts = remote ? remote.threads : threads.slice(0, 6);
    for (const t of ts) out.push({ group: "Chats", icon: "chat", title: t.title, sub: pName(t.projectId), run: go(`/t/${t.id}`) });
    const ps = remote ? remote.projects : [];
    for (const p of ps) out.push({ group: "Bots", icon: "chat", title: p.name, sub: "", run: go(`/p/${p.id}`) });
    const actions: Array<[string, IconName, () => void]> = [
      ["Neuer Chat", "plus", () => { close(); window.dispatchEvent(new CustomEvent("bibu:new-chat")); }],
      ["Workflows", "flow", go("/workflows")],
      ["Automatisierungen", "clock", go("/automations")],
      ["Monitor", "monitor", go("/monitor")],
      ["Einstellungen", "gear", () => { close(); openSettings(); }],
    ];
    for (const [title, icon, run] of actions) if (!q || title.toLowerCase().includes(q.toLowerCase())) out.push({ group: "Aktionen", icon, title, sub: "", run });
    return out;
  }, [remote, threads, projects, q]);

  return (
    <Dialog open={searchOpen} onClose={close} width={560} top>
      <div className="srch">
        <Icon name="search" />
        <input
          autoFocus
          placeholder="Chats, Bots und Aktionen suchen"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSel((s) => Math.min(s + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter") items[sel]?.run();
          }}
        />
      </div>
      <div className="res">
        {items.length === 0 && <div className="res-empty">Nichts gefunden</div>}
        {items.map((it, i) => (
          <div key={`${it.group}-${i}`}>
            {(i === 0 || items[i - 1]?.group !== it.group) && <div className="res-g">{it.group}</div>}
            <button className={`res-i${i === sel ? " sel" : ""}`} onMouseMove={() => setSel(i)} onClick={it.run}>
              <Icon name={it.icon} />
              <span className="item-text">{it.title}</span>
              {it.sub && <span className="res-s">{it.sub}</span>}
            </button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
