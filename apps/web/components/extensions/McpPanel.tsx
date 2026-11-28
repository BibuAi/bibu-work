"use client";

import { useEffect, useState } from "react";
import type { McpRegistryEntry } from "@bibu/shared";
import { del, get, patch, post } from "@/lib/api";
import { Icon } from "../Icon";
import { Empty, Menu, Row, Switch, useConfirm } from "../ui";
import { FormDialog, type FormField } from "../FormDialog";
import { useApp } from "../AppContext";
import { InstallButton, Logo, MarketCard, MarketGrid, SearchBox, SubTabs, useSearch, type InstallState } from "./Market";

type Mcp = { id: string; name: string; logo?: string | null; transport: "http" | "sse"; url: string; enabled: boolean; hasHeaders: boolean; registryName: string | null; auth: "needed" | "connected" | null; lastError: string | null; toolCount: number };
type Test = { ok: boolean; tools: string[]; error: string | null; authUrl: string | null };
type Page = { entries: McpRegistryEntry[]; next: string | null };

function parseHeaders(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of s.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

const MCP_FIELDS: FormField[] = [
  { key: "name", label: "Name (ohne Leerzeichen)", placeholder: "kalender", required: true },
  { key: "url", label: "Adresse", placeholder: "https://server.beispiel.de/mcp", required: true },
  { key: "transport", label: "Transport", type: "select", options: [["http", "Streamable HTTP"], ["sse", "SSE"]] },
  { key: "headers", label: "Header (optional, eine pro Zeile)", type: "textarea", placeholder: "Authorization: Bearer …" },
];

export function McpPanel({ initialView }: { initialView: "discover" | "installed" }) {
  const { toast } = useApp();
  const { confirm, node } = useConfirm();
  const [view, setView] = useState(initialView);
  const [q, setQ] = useState("");
  const [servers, setServers] = useState<Mcp[] | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [more, setMore] = useState<{ query: string; entries: McpRegistryEntry[]; next: string | null } | null>(null);
  const [inputsFor, setInputsFor] = useState<McpRegistryEntry | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const search = useSearch((query) => get<Page>(`/mcp/registry?q=${encodeURIComponent(query)}`), q);

  const load = () => get<Mcp[]>("/mcp").then(setServers);
  useEffect(() => {
    void load();
  }, []);

  const installedNames = new Set((servers ?? []).map((s) => s.registryName).filter((n): n is string => Boolean(n)));
  const stateOf = (e: McpRegistryEntry): InstallState => (installedNames.has(e.name) ? "done" : busy[e.name] ? "busy" : e.remotes.length ? "idle" : "blocked");

  function afterTest(name: string, test: Test) {
    if (test.authUrl) {
      toast(`Weiter zur Anmeldung für ${name}`);
      window.location.assign(test.authUrl);
      return;
    }
    toast(test.ok ? `${name} verbunden: ${test.tools.length} Werkzeuge` : `${name} gespeichert, aber nicht erreichbar: ${test.error}`);
  }

  async function install(e: McpRegistryEntry, values: Record<string, string>) {
    setBusy((b) => ({ ...b, [e.name]: true }));
    try {
      const r = await post<{ server: Mcp; test: Test }>("/mcp/install", { registryName: e.name, remote: 0, values });
      await load();
      afterTest(r.server.name, r.test);
    } finally {
      setBusy((b) => ({ ...b, [e.name]: false }));
    }
  }

  function start(e: McpRegistryEntry) {
    if (e.remotes[0]?.inputs.length) {
      setInputsFor(e);
      return;
    }
    void install(e, {}).catch((err: unknown) => toast(err instanceof Error ? err.message : String(err)));
  }

  async function signIn(s: Mcp) {
    setBusy((b) => ({ ...b, [s.id]: true }));
    try {
      afterTest(s.name, await post<Test>(`/mcp/${s.id}/test`));
      await load();
    } finally {
      setBusy((b) => ({ ...b, [s.id]: false }));
    }
  }

  const base = search.data?.entries ?? [];
  const extra = more && more.query === q.trim() ? more.entries : [];
  const entries = [...base, ...extra.filter((x) => !base.some((b) => b.name === x.name))];
  const next = more && more.query === q.trim() ? more.next : (search.data?.next ?? null);

  async function loadMore() {
    if (!next) return;
    const p = await get<Page>(`/mcp/registry?q=${encodeURIComponent(q.trim())}&cursor=${encodeURIComponent(next)}`);
    setMore((m) => ({ query: q.trim(), entries: [...(m && m.query === q.trim() ? m.entries : []), ...p.entries], next: p.next }));
  }

  const inputFields: FormField[] = (inputsFor?.remotes[0]?.inputs ?? []).map((i) => ({
    key: i.key,
    label: `${i.label}${i.required ? "" : " (optional)"}`,
    type: i.secret ? "password" : "text",
    placeholder: i.placeholder,
    required: i.required,
    hint: i.description || undefined,
  }));

  return (
    <>
      <div className="mk-bar">
        <SubTabs value={view} options={[["discover", "Entdecken", null], ["installed", "Installiert", servers?.length ?? null]]} onChange={setView} />
        <span className="ed-sp" />
        <button className="btn ghost sm" onClick={() => setCustomOpen(true)}><Icon name="plus" />Eigener Server</button>
      </div>

      {view === "discover" ? (
        <div className="mk-pane">
          <SearchBox value={q} onChange={setQ} placeholder="MCP Server in der offiziellen Registry suchen" busy={search.loading && entries.length > 0} />
          <p className="mk-hint">{q.trim() ? "Ergebnisse der MCP Registry" : "Empfohlen"} · Verbindungen stehen ab Mode Browser zur Verfügung. Anbieter mit Anmeldung leiten dich nach der Installation einmal zu ihrer Anmeldeseite.</p>
          <MarketGrid loading={search.loading} empty={entries.length === 0} error={search.error}>
            {entries.map((e) => (
              <MarketCard
                key={e.name}
                logo={<Logo src={e.logo} name={e.title} />}
                title={e.title}
                sub={e.name}
                body={e.description}
                meta={e.localOnly ? "Nur lokal" : e.remotes[0]?.inputs.length ? <><Icon name="keys" />Schlüssel nötig</> : e.remotes.length ? <><Icon name="globe" />Online</> : "Kein Zugang"}
                action={<InstallButton state={stateOf(e)} label="Verbinden" doneLabel="Verbunden" blockedLabel="Nur lokal" onClick={() => start(e)} />}
              />
            ))}
          </MarketGrid>
          {next && !search.loading && <div className="mk-more"><button className="btn ghost sm" onClick={() => void loadMore()}>Mehr laden</button></div>}
        </div>
      ) : servers === null ? null : servers.length === 0 ? (
        <Empty>Noch keine Verbindungen. Entdecke Server in der Registry oder füge einen eigenen hinzu.</Empty>
      ) : (
        <div className="pg-list mk-pane">
          {servers.map((s) => (
            <Row
              key={s.id}
              main={
                <>
                  <Logo src={s.registryName ? `/api/market/logo/mcp?name=${encodeURIComponent(s.registryName)}` : null} name={s.name} size={22} />
                  {s.name}
                  {s.auth === "needed" ? <span className="tag warn">Anmeldung nötig</span> : s.lastError ? <span className="tag warn">Fehler</span> : s.enabled ? <span className="tag">{s.toolCount} Werkzeuge</span> : null}
                  {s.auth === "connected" && <span className="tag soft">Angemeldet</span>}
                  {s.registryName && <span className="tag soft">Registry</span>}
                </>
              }
              sub={<><span className="mono">{s.url}</span> · {s.transport === "sse" ? "SSE" : "Streamable HTTP"}{s.hasHeaders ? " · mit Headern" : ""}{s.lastError && <span className="errline" style={{ display: "block" }}>{s.lastError}</span>}</>}
              right={
                <>
                  {s.auth === "needed" ? (
                    <button className="btn solid sm" disabled={busy[s.id]} onClick={() => void signIn(s)}>Anmelden</button>
                  ) : (
                    <button className="btn ghost sm" disabled={busy[s.id]} onClick={() => void signIn(s)}>Testen</button>
                  )}
                  <Switch on={s.enabled} label="Aktiv" onChange={async (v) => { await patch(`/mcp/${s.id}`, { enabled: v }); await load(); }} />
                  <Menu
                    align="right"
                    items={[
                      ...(s.auth === "connected" ? [{ label: "Abmelden", icon: "logout" as const, onClick: () => void post(`/mcp/${s.id}/signout`).then(load) }] : []),
                      { label: "Löschen", icon: "trash", danger: true, onClick: () => confirm("Verbindung löschen", `„${s.name}“ wird entfernt.`, "Löschen", () => void del(`/mcp/${s.id}`).then(load)) },
                    ]}
                    trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>}
                  />
                </>
              }
            />
          ))}
        </div>
      )}

      <FormDialog
        open={inputsFor !== null}
        title={inputsFor ? `${inputsFor.title} verbinden` : ""}
        okLabel="Verbinden"
        fields={inputFields}
        onClose={() => setInputsFor(null)}
        onSubmit={async (v) => {
          if (!inputsFor) return;
          await install(inputsFor, v);
        }}
      />

      <FormDialog
        open={customOpen}
        title="Eigenen MCP Server hinzufügen"
        fields={MCP_FIELDS}
        okLabel="Hinzufügen"
        onClose={() => setCustomOpen(false)}
        onSubmit={async (v) => {
          const r = await post<{ server: Mcp; test: Test }>("/mcp", { name: v.name, url: v.url, transport: v.transport || "http", headers: parseHeaders(v.headers ?? ""), enabled: true });
          setView("installed");
          await load();
          afterTest(r.server.name, r.test);
        }}
      />
      {node}
    </>
  );
}
