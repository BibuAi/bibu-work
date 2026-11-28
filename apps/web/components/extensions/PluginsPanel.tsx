"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, del, get, patch, post, upload } from "@/lib/api";
import { Icon } from "../Icon";
import { Empty, Menu, Row, Switch, useConfirm } from "../ui";
import { useApp } from "../AppContext";
import { Logo } from "./Market";

type Plugin = { id: string; name: string; version: string; description: string; enabled: boolean; tools: Array<{ name: string; description: string }>; hasInstructions: boolean; path: string };

export function PluginsPanel() {
  const { toast } = useApp();
  const { confirm, node } = useConfirm();
  const [plugins, setPlugins] = useState<Plugin[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const zip = useRef<HTMLInputElement>(null);
  const load = () => get<Plugin[]>("/plugins").then(setPlugins);
  useEffect(() => {
    void load();
  }, []);

  async function installZip(f: File, confirmed: boolean): Promise<void> {
    setBusy("zip");
    try {
      const p = await upload<Plugin>("/plugins", [f], confirmed ? { confirm: "1" } : {});
      toast(`Plugin ${p.name} installiert`);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 428) {
        confirm("Plugin installieren", `${f.name} bringt eigene Werkzeuge mit, die der Agent nutzen kann. Installiere nur Plugins aus vertrauenswürdiger Quelle.`, "Installieren", () => void installZip(f, true));
        return;
      }
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="mk-bar">
        <span className="mk-hint" style={{ margin: 0 }}>Plugin Werkzeuge laufen in der Box des Threads und stehen im Mode Voll zur Verfügung.</span>
        <span className="ed-sp" />
        <button
          className="btn ghost sm"
          disabled={busy === "scan"}
          onClick={async () => {
            setBusy("scan");
            try {
              const r = await post<{ found: string[]; errors: Array<{ folder: string; error: string }> }>("/plugins/scan");
              await load();
              toast(r.errors.length ? `Fehler in ${r.errors.map((e) => e.folder).join(", ")}: ${r.errors[0]?.error}` : `${r.found.length} Plugins gefunden`);
            } finally {
              setBusy(null);
            }
          }}
        >
          <Icon name="retry" />Ordner prüfen
        </button>
        <button className="btn solid sm" disabled={busy === "zip"} onClick={() => zip.current?.click()}><Icon name="download" />Plugin hochladen</button>
      </div>
      <input
        ref={zip}
        type="file"
        accept=".zip"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void installZip(f, false);
        }}
      />
      {plugins === null ? null : plugins.length === 0 ? (
        <Empty>Noch keine Plugins. Ein Plugin ist ein Ordner mit plugin.json, der Anweisungen und Werkzeuge mitbringt.</Empty>
      ) : (
        <div className="pg-list mk-pane">
          {plugins.map((p) => (
            <Row
              key={p.id}
              main={<><Logo src={null} name={p.name} size={22} />{p.name}<span className="tag soft">{p.version}</span>{p.hasInstructions && <span className="tag soft">Anweisungen</span>}</>}
              sub={<>{p.description}{p.tools.length > 0 && <><br />Werkzeuge: {p.tools.map((t) => t.name).join(", ")}</>}</>}
              right={
                <>
                  <Switch on={p.enabled} label="Aktiv" onChange={async (v) => { await patch(`/plugins/${p.id}`, { enabled: v }); await load(); }} />
                  <Menu align="right" items={[{ label: "Entfernen", icon: "trash", danger: true, onClick: () => confirm("Plugin entfernen", `„${p.name}“ und sein Ordner werden gelöscht.`, "Entfernen", () => void del(`/plugins/${p.id}`).then(load)) }]} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>} />
                </>
              }
            />
          ))}
        </div>
      )}
      <div className="pg-card">
        <div className="pg-card-t">Aufbau eines Plugins</div>
        <pre className="preview-text">{`mein-plugin/
  plugin.json
  INSTRUCTIONS.md      (optional)
  tool.py              (beliebige Dateien)

plugin.json:
{
  "name": "mein-plugin",
  "version": "1.0.0",
  "description": "Was das Plugin kann",
  "tools": [{
    "name": "zaehlen",
    "description": "Zählt Wörter in einem Text",
    "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] },
    "command": "python3 /plugins/mein-plugin/tool.py"
  }]
}`}</pre>
        <p className="pg-foot">Das Werkzeug läuft in der Box des Threads. Die Eingabe kommt als JSON über stdin und in BIBU_INPUT, die Ausgabe ist stdout. Als ZIP hochladen oder in den Ordner plugins deiner Daten legen und „Ordner prüfen“ wählen.</p>
      </div>
      {node}
    </>
  );
}
