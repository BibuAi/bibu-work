"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, del, get, patch, post, upload } from "@/lib/api";
import { PageShell } from "@/components/PageShell";
import { Icon } from "@/components/Icon";
import { Empty, Menu, PageHead, Row, Switch, Tabs, useConfirm } from "@/components/ui";
import { FormDialog } from "@/components/FormDialog";
import { useApp } from "@/components/AppContext";

type Mcp = { id: string; name: string; transport: "http" | "sse"; url: string; enabled: boolean; hasHeaders: boolean; lastError: string | null; toolCount: number };
type Plugin = { id: string; name: string; version: string; description: string; enabled: boolean; tools: Array<{ name: string; description: string }>; hasInstructions: boolean; path: string };

function parseHeaders(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of s.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

const MCP_FIELDS = [
  { key: "name", label: "Name (ohne Leerzeichen)", placeholder: "kalender", required: true },
  { key: "url", label: "Adresse", placeholder: "https://server.beispiel.de/mcp", required: true },
  { key: "transport", label: "Transport", type: "select" as const, options: [["http", "Streamable HTTP"], ["sse", "SSE"]] as Array<[string, string]> },
  { key: "headers", label: "Header (optional, eine pro Zeile)", type: "textarea" as const, placeholder: "Authorization: Bearer …" },
];

export default function ExtensionsPage() {
  const { toast } = useApp();
  const [tab, setTab] = useState<"conn" | "plug">("conn");
  const [mcp, setMcp] = useState<Mcp[] | null>(null);
  const [plugins, setPlugins] = useState<Plugin[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const zip = useRef<HTMLInputElement>(null);
  const { confirm, node } = useConfirm();
  const loadMcp = () => get<Mcp[]>("/mcp").then(setMcp);
  const loadPlugins = () => get<Plugin[]>("/plugins").then(setPlugins);
  useEffect(() => {
    void loadMcp();
    void loadPlugins();
  }, []);

  return (
    <PageShell title="Erweiterungen">
      <PageHead
        title="Erweiterungen"
        sub="Verbinde Apps und Werkzeuge, damit BibuWork mehr erledigen kann. Verbindungen gibt es ab Mode Browser, Plugin Werkzeuge im Mode Voll."
        actions={
          tab === "conn" ? (
            <button className="btn solid" onClick={() => setAddOpen(true)}>MCP Server hinzufügen</button>
          ) : (
            <>
              <button className="btn ghost" disabled={busy === "scan"} onClick={async () => { setBusy("scan"); try { const r = await post<{ found: string[]; errors: Array<{ folder: string; error: string }> }>("/plugins/scan"); await loadPlugins(); toast(r.errors.length ? `Fehler in ${r.errors.map((e) => e.folder).join(", ")}: ${r.errors[0]?.error}` : `${r.found.length} Plugins gefunden`); } finally { setBusy(null); } }}>Ordner prüfen</button>
              <button className="btn solid" disabled={busy === "zip"} onClick={() => zip.current?.click()}>Plugin hochladen</button>
            </>
          )
        }
      />
      <Tabs value={tab} options={[["conn", "Verbindungen"], ["plug", "Plugins"]]} onChange={setTab} />
      <input
        ref={zip}
        type="file"
        accept=".zip"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const install = async (confirmed: boolean) => {
            setBusy("zip");
            try {
              const p = await upload<Plugin>("/plugins", [f], confirmed ? { confirm: "1" } : {});
              toast(`Plugin ${p.name} installiert`);
              await loadPlugins();
            } catch (err) {
              if (err instanceof ApiError && err.status === 428) {
                confirm("Plugin installieren", `${f.name} bringt eigene Werkzeuge mit, die der Agent nutzen kann. Installiere nur Plugins aus vertrauenswürdiger Quelle.`, "Installieren", () => void install(true));
                return;
              }
              toast(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(null);
            }
          };
          await install(false);
        }}
      />
      {tab === "conn" &&
        (mcp === null ? null : mcp.length === 0 ? (
          <Empty>Noch keine Verbindungen. Füge einen MCP Server mit Streamable HTTP oder SSE hinzu.</Empty>
        ) : (
          <div className="pg-list">
            {mcp.map((s) => (
              <Row
                key={s.id}
                main={<>{s.name}{s.lastError ? <span className="tag warn">Fehler</span> : s.enabled ? <span className="tag">{s.toolCount} Werkzeuge</span> : null}</>}
                sub={<><span className="mono">{s.url}</span> · {s.transport === "sse" ? "SSE" : "Streamable HTTP"}{s.hasHeaders ? " · mit Headern" : ""}{s.lastError && <span className="errline" style={{ display: "block" }}>{s.lastError}</span>}</>}
                right={
                  <>
                    <button className="btn ghost sm" disabled={busy === s.id} onClick={async () => { setBusy(s.id); try { const r = await post<{ ok: boolean; tools: string[]; error: string | null }>(`/mcp/${s.id}/test`); toast(r.ok ? `Verbunden: ${r.tools.length} Werkzeuge` : `Fehler: ${r.error}`); await loadMcp(); } finally { setBusy(null); } }}>Testen</button>
                    <Switch on={s.enabled} label="Aktiv" onChange={async (v) => { await patch(`/mcp/${s.id}`, { enabled: v }); await loadMcp(); }} />
                    <button className="icon-btn sm" aria-label="Löschen" title="Löschen" onClick={() => confirm("Verbindung löschen", `„${s.name}“ wird entfernt.`, "Löschen", () => void del(`/mcp/${s.id}`).then(loadMcp))}><Icon name="trash" /></button>
                  </>
                }
              />
            ))}
          </div>
        ))}
      {tab === "plug" && (
        <>
          {plugins === null ? null : plugins.length === 0 ? (
            <Empty>Noch keine Plugins. Ein Plugin ist ein Ordner mit plugin.json, der Anweisungen und Werkzeuge mitbringt.</Empty>
          ) : (
            <div className="pg-list">
              {plugins.map((p) => (
                <Row
                  key={p.id}
                  main={<>{p.name}<span className="tag soft">{p.version}</span>{p.hasInstructions && <span className="tag soft">Anweisungen</span>}</>}
                  sub={<>{p.description}{p.tools.length > 0 && <><br />Werkzeuge: {p.tools.map((t) => t.name).join(", ")}</>}</>}
                  right={
                    <>
                      <Switch on={p.enabled} label="Aktiv" onChange={async (v) => { await patch(`/plugins/${p.id}`, { enabled: v }); await loadPlugins(); }} />
                      <Menu align="right" items={[{ label: "Entfernen", icon: "trash", danger: true, onClick: () => confirm("Plugin entfernen", `„${p.name}“ und sein Ordner werden gelöscht.`, "Entfernen", () => void del(`/plugins/${p.id}`).then(loadPlugins)) }]} trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>} />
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
        </>
      )}
      <FormDialog
        open={addOpen}
        title="MCP Server hinzufügen"
        fields={MCP_FIELDS}
        okLabel="Hinzufügen"
        onClose={() => setAddOpen(false)}
        onSubmit={async (v) => {
          const r = await post<{ test: { ok: boolean; tools: string[]; error: string | null } }>("/mcp", { name: v.name, url: v.url, transport: v.transport || "http", headers: parseHeaders(v.headers ?? ""), enabled: true });
          toast(r.test.ok ? `Verbunden: ${r.test.tools.length} Werkzeuge` : `Gespeichert, aber nicht erreichbar: ${r.test.error}`);
          await loadMcp();
        }}
      />
      {node}
    </PageShell>
  );
}
