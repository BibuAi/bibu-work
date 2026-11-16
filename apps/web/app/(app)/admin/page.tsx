"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { del, get, patch, post, put } from "@/lib/api";
import { dateTime, initials, money, relTime, tokens } from "@/lib/format";
import type { Decision, ProviderId } from "@/lib/types";
import { PageShell } from "@/components/PageShell";
import { Icon } from "@/components/Icon";
import { Empty, Menu, PageHead, Row, Seg, Switch, Tabs, useConfirm } from "@/components/ui";
import { FormDialog, type FormField } from "@/components/FormDialog";
import { useApp } from "@/components/AppContext";
import { PolicyEditor, usePolicyRules, type PolicyMap } from "@/components/PolicyEditor";

type AdminUser = { id: string; name: string; email: string; role: string; disabled: boolean; createdAt: string; monthCostUsd: number; monthTokens: number; limitCostUsd: number | null; limitTokens: number | null; screenAllowed: boolean };
type Invite = { id: string; email: string | null; role: string; url: string; usedAt: string | null; expiresAt: string; createdAt: string };
type Models = {
  hasAnthropicKey: boolean;
  anthropicFromEnv: boolean;
  openaiBaseUrl: string | null;
  hasOpenaiKey: boolean;
  openaiFromEnv: boolean;
  defaultProvider: ProviderId | null;
  defaultModels: { anthropic: string; openai: string; chatgpt: string | null };
  allowUserKeys: boolean;
  prices: Record<string, { input: number; output: number }>;
  monitor: { maxSteps: number; maxStepCostUsd: number; maxJobCostUsd: number; maxConsecutiveErrors: number; maxRepeatedCalls: number };
};
type Audit = { id: string; userName: string | null; tool: string; category: string; permissionMode: string; decision: string; status: string; durationMs: number | null; input: unknown; output: string | null; createdAt: string; threadId: string | null };
type Runner = { id: string; name: string; labels: string[]; capabilities: string[]; version: string; connected: boolean; lastSeenAt: string; boxes: Array<{ threadId: string; running: boolean; lastUsedAt: string }> };

type Tab = "users" | "invites" | "models" | "safety" | "audit" | "runners" | "inst";
type KillRow = { id: string; scope: "global" | "user"; targetUserId: string | null; targetName: string | null; reason: string; createdByRole: string; createdAt: string };

function SafetyTab() {
  const { toast, reloadMe, onUserEvent } = useApp();
  const rules = usePolicyRules();
  const { confirm, node } = useConfirm();
  const [kills, setKills] = useState<KillRow[] | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [policy, setPolicy] = useState<PolicyMap>({});
  const [timeout, setTimeoutMin] = useState("30");
  const [target, setTarget] = useState("");
  const loadKills = () => get<KillRow[]>("/admin/kill-switches").then(setKills);
  useEffect(() => {
    void loadKills();
    void get<AdminUser[]>("/admin/users").then(setUsers);
    void get<{ policy: PolicyMap; approvalTimeoutMinutes: number }>("/admin/policy").then((p) => {
      setPolicy(p.policy);
      setTimeoutMin(String(p.approvalTimeoutMinutes));
    });
    return onUserEvent((e) => {
      if (e.type === "killswitch") void loadKills();
    });
  }, [onUserEvent]);

  const activate = (scope: "global" | "user", userId?: string) => {
    const name = users.find((u) => u.id === userId)?.name ?? "";
    confirm(
      scope === "global" ? "Alles für alle stoppen" : `Alles für ${name} stoppen`,
      "Bricht alle betroffenen Jobs sofort ab, stoppt die Boxen auf allen Runnern und sperrt neue Werkzeugaufrufe, bis der Kill Switch aufgehoben wird.",
      "Kill Switch auslösen",
      () =>
        void post<{ jobs: number; boxes: number }>("/admin/kill-switches", { scope, userId, reason: "Vom Admin ausgelöst" }).then(
          (r) => {
            toast(`Gestoppt: ${r.jobs} Jobs, ${r.boxes} Boxen`);
            void loadKills();
            void reloadMe();
          },
          (err: unknown) => toast(err instanceof Error ? err.message : String(err)),
        ),
    );
  };

  const releaseKill = async (id: string) => {
    await del(`/admin/kill-switches/${id}`);
    toast("Aufgehoben");
    void loadKills();
    void reloadMe();
  };

  const savePolicy = async (next: PolicyMap, minutes = timeout) => {
    setPolicy(next);
    const n = Math.round(Number(minutes));
    if (!Number.isFinite(n) || n < 1 || n > 1440) return toast("Zeitlimit zwischen 1 und 1440 Minuten");
    try {
      await patch("/admin/policy", { policy: next, approvalTimeoutMinutes: n });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const builtin = (key: string): Decision => rules.find((x) => x.key === key)?.default ?? "ask";
  const [egress, setEgress] = useState<{ defaultMode: "none" | "list" | "open"; allowlist: string[]; runners: Array<{ id: string; name: string; egress: boolean }> } | null>(null);
  const [allowText, setAllowText] = useState("");
  const [screenCfg, setScreenCfg] = useState<{ sessionMinutes: number; frameIntervalMs: number } | null>(null);
  useEffect(() => {
    void get<{ sessionMinutes: number; frameIntervalMs: number }>("/admin/screen").then(setScreenCfg);
  }, []);
  const saveScreen = async (next: { sessionMinutes: number; frameIntervalMs: number }) => {
    setScreenCfg(next);
    try {
      await put("/admin/screen", next);
      toast("Gespeichert");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };
  useEffect(() => {
    void get<{ defaultMode: "none" | "list" | "open"; allowlist: string[]; runners: Array<{ id: string; name: string; egress: boolean }> }>("/admin/egress").then((e) => {
      setEgress(e);
      setAllowText(e.allowlist.join(String.fromCharCode(10)));
    });
  }, []);
  const saveEgress = async (body: { defaultMode?: "none" | "list" | "open"; allowlist?: string[] }) => {
    try {
      const next = await patch<{ defaultMode: "none" | "list" | "open"; allowlist: string[] }>("/admin/egress", body);
      setEgress((e) => (e ? { ...e, ...next } : e));
      setAllowText(next.allowlist.join(String.fromCharCode(10)));
      toast("Gespeichert");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      {node}
      <h3 className="pg-h3">Kill Switch</h3>
      <div className="pg-list">
        <Row
          main="Global"
          sub="Stoppt sofort alle Jobs und Boxen aller Nutzer und sperrt neue Werkzeugaufrufe."
          right={<button className="btn ghost sm kill-btn" onClick={() => activate("global")}><Icon name="stop" />Alles stoppen</button>}
        />
        <Row
          main="Pro Nutzer"
          sub="Stoppt nur die Jobs und Boxen eines Nutzers."
          right={
            <>
              <select className="fld sm" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Nutzer">
                <option value="">Nutzer wählen</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <button className="btn ghost sm kill-btn" disabled={!target} onClick={() => activate("user", target)}><Icon name="stop" />Stoppen</button>
            </>
          }
        />
      </div>
      <h3 className="pg-h3">Aktive Kill Switches</h3>
      {kills && kills.length === 0 && <Empty>Keiner aktiv.</Empty>}
      {kills && kills.length > 0 && (
        <div className="pg-list">
          {kills.map((k) => (
            <Row
              key={k.id}
              main={<>{k.scope === "global" ? "Global" : (k.targetName ?? "Nutzer")}<span className="tag warn">{k.createdByRole === "admin" ? "vom Admin" : "vom Nutzer"}</span></>}
              sub={`${k.reason || "Ohne Grund"} · seit ${dateTime(k.createdAt)}`}
              right={<button className="btn solid sm" onClick={() => void releaseKill(k.id)}>Aufheben</button>}
            />
          ))}
        </div>
      )}
      <h3 className="pg-h3">Netz der Boxen</h3>
      {egress && (
        <div className="pg-card">
          <Row
            main="Standard für neue Threads"
            sub="Private Netze, Host, Metadaten Adressen und andere Container sind in jedem Modus gesperrt."
            right={<Seg<"none" | "list" | "open"> value={egress.defaultMode} options={[["none", "Kein Netz"], ["list", "Nur Liste"], ["open", "Offen"]]} onChange={(v) => void saveEgress({ defaultMode: v })} />}
          />
          <label className="fld-l">
            <span>Erlaubte Domains für Nur Liste, eine pro Zeile. Subdomains sind eingeschlossen.</span>
            <textarea className="fld mono" rows={8} value={allowText} onChange={(e) => setAllowText(e.target.value)} />
          </label>
          <div className="row-gap">
            <button className="btn solid sm" onClick={() => void saveEgress({ allowlist: allowText.split(/\s+/).map((s) => s.trim()).filter(Boolean) })}>Liste speichern</button>
            <span className="muted small">{egress.runners.length === 0 ? "Kein Runner verbunden" : egress.runners.map((r) => `${r.name}: ${r.egress ? "Egress Proxy aktiv" : "ohne Egress Proxy, nur Kein Netz möglich"}`).join(" · ")}</span>
          </div>
        </div>
      )}
      <h3 className="pg-h3">Bildschirm Stufe</h3>
      {screenCfg && (
        <div className="pg-list">
          <Row
            main="Dauer einer Sitzung in Minuten"
            sub="Jede Sitzung braucht eine Freigabe und endet danach automatisch. Freigeschaltet wird die Stufe pro Nutzer im Tab Nutzer."
            right={<input className="fld sm" style={{ width: 90 }} type="number" min={1} max={240} defaultValue={screenCfg.sessionMinutes} onBlur={(e) => void saveScreen({ ...screenCfg, sessionMinutes: Math.min(240, Math.max(1, Math.round(Number(e.target.value)))) })} />}
          />
          <Row
            main="Abstand der Live Bilder in Millisekunden"
            right={<input className="fld sm" style={{ width: 90 }} type="number" min={500} max={10000} step={500} defaultValue={screenCfg.frameIntervalMs} onBlur={(e) => void saveScreen({ ...screenCfg, frameIntervalMs: Math.min(10_000, Math.max(500, Math.round(Number(e.target.value)))) })} />}
          />
        </div>
      )}
      <h3 className="pg-h3">Vorgaben für Freigaben</h3>
      <p className="pg-foot" style={{ marginTop: 0 }}>Gilt für alle Nutzer, solange sie in ihren Einstellungen oder im Thread nichts anderes festlegen. Was du hier verbietest, können Nutzer nicht lockern.</p>
      <div className="pg-card">
        <PolicyEditor rules={rules} value={policy} inherited={builtin} inheritLabel="Eingebaut" onChange={(n) => void savePolicy(n)} />
        <label className="fld-l" style={{ marginTop: 14 }}>
          <span>Zeitlimit für Freigaben in Minuten. Danach gilt die Anfrage als abgelehnt.</span>
          <input className="fld" type="number" min={1} max={1440} value={timeout} onChange={(e) => setTimeoutMin(e.target.value)} onBlur={() => void savePolicy(policy, timeout)} />
        </label>
      </div>
    </>
  );
}
type Instance = { appUrl: string; version: string; users: number; threads: number; firecrawl: string; browserless: string; dataDir: string };

function InstanceTab() {
  const [i, setI] = useState<Instance | null>(null);
  useEffect(() => {
    void get<Instance>("/admin/instance").then(setI);
  }, []);
  if (!i) return null;
  const rows: Array<[string, string]> = [
    ["Betrieb", "Selbst gehostet auf deinem Server"],
    ["Adresse", i.appUrl],
    ["Version", i.version],
    ["Lizenz", "Open Source, MIT"],
    ["Nutzer", String(i.users)],
    ["Threads", String(i.threads)],
    ["Firecrawl", i.firecrawl],
    ["Browserless", i.browserless],
    ["Daten", i.dataDir],
  ];
  return (
    <>
      <div className="pg-list">
        {rows.map(([k, v]) => (
          <Row key={k} main={k} sub={<span className={k === "Adresse" || k === "Firecrawl" || k === "Browserless" || k === "Daten" ? "mono" : undefined}>{v}</span>} />
        ))}
      </div>
      <p className="pg-foot">Sicherung: Volumes postgres-data und bibuwork-data regelmäßig sichern, zum Beispiel mit pg_dump und einem Backup des Daten Volumes.</p>
    </>
  );
}

function UsersTab() {
  const { me, toast } = useApp();
  const [list, setList] = useState<AdminUser[] | null>(null);
  const [budget, setBudget] = useState<AdminUser | null>(null);
  const { confirm, node } = useConfirm();
  const load = () => get<AdminUser[]>("/admin/users").then(setList);
  useEffect(() => {
    void load();
  }, []);
  const fields = useMemo<FormField[]>(
    () => [
      { key: "cost", label: "Monatliches Kostenlimit in $ (leer für kein Limit)", type: "number", value: budget?.limitCostUsd?.toString() ?? "" },
      { key: "tokens", label: "Monatliches Tokenlimit (leer für kein Limit)", type: "number", value: budget?.limitTokens?.toString() ?? "" },
    ],
    [budget],
  );
  return (
    <>
      {list && (
        <div className="pg-list">
          {list.map((u) => (
            <Row
              key={u.id}
              main={<><span className="avatar sm">{initials(u.name)}</span>{u.name}<span className="tag soft">{u.role === "admin" ? "Admin" : "Nutzer"}</span>{u.screenAllowed && <span className="tag warn">Bildschirm</span>}{u.disabled && <span className="tag warn">Gesperrt</span>}</>}
              sub={`${u.email}. Diesen Monat ${money(u.monthCostUsd)} und ${tokens(u.monthTokens)} Tokens. Limit ${u.limitCostUsd !== null ? money(u.limitCostUsd) : "keins"}${u.limitTokens !== null ? `, ${tokens(u.limitTokens)} Tokens` : ""}.`}
              right={
                <>
                  <button className="btn ghost sm" onClick={() => setBudget(u)}>Budget</button>
                  {u.id !== me?.user.id && (
                    <Menu
                      align="right"
                      items={[
                        { label: u.role === "admin" ? "Zum Nutzer machen" : "Zum Admin machen", icon: "shield", onClick: () => void patch(`/admin/users/${u.id}`, { role: u.role === "admin" ? "user" : "admin" }).then(load) },
                        { label: u.disabled ? "Entsperren" : "Sperren", icon: "x", onClick: () => void patch(`/admin/users/${u.id}`, { disabled: !u.disabled }).then(load) },
                        {
                          label: u.screenAllowed ? "Bildschirm Stufe entziehen" : "Bildschirm Stufe erlauben",
                          icon: "monitor",
                          onClick: () =>
                            u.screenAllowed
                              ? void put(`/admin/users/${u.id}/screen`, { allowed: false }).then(load)
                              : confirm("Bildschirm Stufe erlauben", `${u.name} darf dann Threads auf Bildschirm stellen. Jede Sitzung braucht trotzdem eine Freigabe und endet nach dem Zeitlimit.`, "Erlauben", () => void put(`/admin/users/${u.id}/screen`, { allowed: true }).then(load)),
                        },
                        { sep: true },
                        { label: "Entfernen", icon: "trash", danger: true, onClick: () => confirm("Nutzer entfernen", `${u.name} und alle Daten dieses Kontos werden gelöscht.`, "Entfernen", () => void del(`/admin/users/${u.id}`).then(load).then(() => toast("Entfernt"))) },
                      ]}
                      trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>}
                    />
                  )}
                </>
              }
            />
          ))}
        </div>
      )}
      <p className="pg-foot">Bei Erreichen des Limits werden neue Aufgaben gesperrt und laufende Jobs am nächsten Prüfpunkt pausiert. Der Nutzer sieht den Grund.</p>
      <FormDialog
        open={Boolean(budget)}
        title={`Budget für ${budget?.name ?? ""}`}
        fields={fields}
        okLabel="Speichern"
        onClose={() => setBudget(null)}
        onSubmit={async (v) => {
          if (!budget) return;
          await put(`/admin/users/${budget.id}/budget`, { monthlyCostUsd: v.cost ? Number(v.cost) : null, monthlyTokens: v.tokens ? Math.round(Number(v.tokens)) : null });
          await load();
        }}
      />
      {node}
    </>
  );
}

const INVITE_FIELDS: FormField[] = [
  { key: "email", label: "E-Mail (optional, bindet die Einladung an diese Adresse)", placeholder: "name@beispiel.de" },
  { key: "role", label: "Rolle", type: "select", options: [["user", "Nutzer"], ["admin", "Admin"]] },
  { key: "days", label: "Gültig für Tage", type: "number", value: "7" },
];

function InvitesTab() {
  const { toast } = useApp();
  const [list, setList] = useState<Invite[] | null>(null);
  const [open, setOpen] = useState(false);
  const load = () => get<Invite[]>("/admin/invites").then(setList);
  useEffect(() => {
    void load();
  }, []);
  const copy = (url: string) => {
    void navigator.clipboard?.writeText(url);
    toast("Einladungslink kopiert");
  };
  return (
    <>
      <div><button className="btn solid" onClick={() => setOpen(true)}>Einladung erstellen</button></div>
      {list === null ? null : list.length === 0 ? <Empty>Noch keine Einladungen.</Empty> : (
        <div className="pg-list">
          {list.map((i) => {
            const expired = new Date(i.expiresAt).getTime() < Date.now();
            return (
              <Row
                key={i.id}
                main={<>{i.email ?? "Offene Einladung"}<span className="tag soft">{i.role === "admin" ? "Admin" : "Nutzer"}</span>{i.usedAt ? <span className="tag">Genutzt</span> : expired ? <span className="tag warn">Abgelaufen</span> : null}</>}
                sub={<><span className="mono">{i.url}</span><br />{i.usedAt ? `Genutzt ${relTime(i.usedAt)}` : `Gültig bis ${dateTime(i.expiresAt)}`}</>}
                right={
                  <>
                    {!i.usedAt && !expired && <button className="icon-btn sm" title="Kopieren" aria-label="Kopieren" onClick={() => copy(i.url)}><Icon name="copy" /></button>}
                    <button className="icon-btn sm" title="Löschen" aria-label="Löschen" onClick={() => void del(`/admin/invites/${i.id}`).then(load)}><Icon name="trash" /></button>
                  </>
                }
              />
            );
          })}
        </div>
      )}
      <FormDialog
        open={open}
        title="Einladung erstellen"
        fields={INVITE_FIELDS}
        okLabel="Erstellen"
        onClose={() => setOpen(false)}
        onSubmit={async (v) => {
          const r = await post<{ url: string }>("/admin/invites", { email: v.email || undefined, role: v.role || "user", expiresInDays: Number(v.days) || 7 });
          copy(r.url);
          await load();
        }}
      />
    </>
  );
}

function ModelsTab() {
  const { toast, reloadMe } = useApp();
  const [m, setM] = useState<Models | null>(null);
  const [anthropicKey, setAnthropicKey] = useState("");
  const [openaiKey, setOpenaiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [prices, setPrices] = useState("");
  const load = () =>
    get<Models>("/admin/models").then((r) => {
      setM(r);
      setBaseUrl(r.openaiBaseUrl ?? "");
      setPrices(Object.entries(r.prices).map(([k, v]) => `${k}: ${v.input} / ${v.output}`).join("\n"));
    });
  useEffect(() => {
    void load();
  }, []);
  if (!m) return null;
  const save = async (body: Record<string, unknown>) => {
    try {
      await patch("/admin/models", body);
      toast("Gespeichert");
      await load();
      await reloadMe();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };
  const mon = m.monitor;
  const num = (k: keyof Models["monitor"], label: string, sub: string, step = 1) => (
    <Row key={k} main={label} sub={sub} right={<input className="fld sm" style={{ width: 100 }} type="number" step={step} defaultValue={mon[k]} onBlur={(e) => void save({ monitor: { [k]: Number(e.target.value) } })} />} />
  );
  return (
    <>
      <h3 className="pg-h3">Anbieter</h3>
      <div className="pg-list">
        <div className="pg-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
          <div className="pg-main">Anthropic API</div>
          <div className="row-gap">
            <input className="fld sm grow mono" type="password" placeholder={m.hasAnthropicKey ? (m.anthropicFromEnv ? "Aus ANTHROPIC_API_KEY, neu eintragen zum Überschreiben" : "•••••••• gespeichert") : "sk-ant-…"} value={anthropicKey} onChange={(e) => setAnthropicKey(e.target.value)} style={{ flex: 1 }} />
            <button className="btn ghost sm" disabled={!anthropicKey} onClick={() => void save({ anthropicApiKey: anthropicKey }).then(() => setAnthropicKey(""))}>Speichern</button>
            {m.hasAnthropicKey && !m.anthropicFromEnv && <button className="btn danger sm" onClick={() => void save({ anthropicApiKey: null })}>Entfernen</button>}
          </div>
          <div className="row-gap"><span className="muted small">Standardmodell</span><input className="fld sm mono" defaultValue={m.defaultModels.anthropic} onBlur={(e) => void save({ defaultModels: { anthropic: e.target.value } })} /></div>
        </div>
        <div className="pg-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
          <div className="pg-main">OpenAI kompatibel</div>
          <div className="row-gap">
            <input className="fld sm mono" placeholder="https://api.beispiel.de/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} style={{ flex: 1 }} />
            <input className="fld sm mono" type="password" placeholder={m.hasOpenaiKey ? "•••••••• gespeichert" : "API Schlüssel"} value={openaiKey} onChange={(e) => setOpenaiKey(e.target.value)} style={{ flex: 1 }} />
            <button className="btn ghost sm" onClick={() => void save({ openaiBaseUrl: baseUrl || null, ...(openaiKey ? { openaiApiKey: openaiKey } : {}) }).then(() => setOpenaiKey(""))}>Speichern</button>
          </div>
          <div className="row-gap"><span className="muted small">Standardmodell</span><input className="fld sm mono" defaultValue={m.defaultModels.openai} onBlur={(e) => void save({ defaultModels: { openai: e.target.value } })} /></div>
        </div>
        <div className="pg-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
          <div className="pg-main">ChatGPT Konto</div>
          <div className="pg-sub">Jede Person verbindet ihr eigenes Konto in den Einstellungen. Ohne Eintrag nimmt BibuWork das erste Modell aus der Liste des Kontos.</div>
          <div className="row-gap"><span className="muted small">Standardmodell</span><input className="fld sm mono" placeholder="automatisch" defaultValue={m.defaultModels.chatgpt ?? ""} onBlur={(e) => void save({ defaultModels: { chatgpt: e.target.value } })} /></div>
        </div>
        <Row main="Standard Anbieter" sub="Für Nutzer, die selbst keinen gewählt haben" right={<Seg<string> value={m.defaultProvider ?? "auto"} options={[["auto", "Automatisch"], ["chatgpt", "ChatGPT"], ["anthropic", "Anthropic"], ["openai", "OpenAI"]]} onChange={(v) => void save({ defaultProvider: v === "auto" ? null : v })} />} />
        <Row main="Eigene Schlüssel erlauben" sub="Nutzer dürfen eigene API Schlüssel und Adressen eintragen" right={<Switch on={m.allowUserKeys} label="Eigene Schlüssel" onChange={(v) => void save({ allowUserKeys: v })} />} />
      </div>
      <h3 className="pg-h3">Monitor</h3>
      <div className="pg-list">
        {num("maxSteps", "Schritte pro Job", "Danach pausiert der Job und kann fortgesetzt werden")}
        {num("maxStepCostUsd", "Kostenspitze pro Schritt in $", "Ein teurerer Schritt pausiert den Job", 0.1)}
        {num("maxJobCostUsd", "Kostengrenze pro Job in $", "Ab diesem Betrag pausiert der Job", 0.5)}
        {num("maxConsecutiveErrors", "Fehlerschleife", "Schritte hintereinander, in denen alle Werkzeuge scheitern")}
        {num("maxRepeatedCalls", "Wiederholungen", "Gleicher Werkzeugaufruf so oft hintereinander")}
      </div>
      <h3 className="pg-h3">Preise pro Million Tokens</h3>
      <div className="pg-card">
        <textarea className="fld area mono" value={prices} onChange={(e) => setPrices(e.target.value)} placeholder={"modell: eingabe / ausgabe\nmein-modell: 0.5 / 1.5"} />
        <div className="row-gap">
          <button
            className="btn ghost sm"
            onClick={() => {
              const out: Record<string, { input: number; output: number }> = {};
              for (const line of prices.split("\n")) {
                const mm = /^\s*([^:]+):\s*([\d.]+)\s*\/\s*([\d.]+)/.exec(line);
                if (mm?.[1] && mm[2] && mm[3]) out[mm[1].trim()] = { input: Number(mm[2]), output: Number(mm[3]) };
              }
              void save({ prices: out });
            }}
          >
            Preise speichern
          </button>
          <span className="muted small">Eigene Preise überschreiben die eingebauten Listenpreise.</span>
        </div>
      </div>
    </>
  );
}

function AuditTab() {
  const [list, setList] = useState<Audit[] | null>(null);
  const [tool, setTool] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const load = (before?: string) => get<Audit[]>(`/admin/audit?limit=100${tool ? `&tool=${encodeURIComponent(tool)}` : ""}${before ? `&before=${encodeURIComponent(before)}` : ""}`).then((r) => setList((l) => (before && l ? [...l, ...r] : r)));
  useEffect(() => {
    void load();
  }, [tool]);
  return (
    <>
      <div className="row-gap">
        <input className="fld sm" placeholder="Nach Werkzeug filtern, zum Beispiel shell" value={tool} onChange={(e) => setTool(e.target.value)} style={{ width: 280 }} />
        <button className="btn ghost sm" onClick={() => void load()}>Neu laden</button>
      </div>
      {list === null ? null : list.length === 0 ? <Empty>Noch keine Einträge.</Empty> : (
        <div className="table-wrap">
          <table className="log-table">
            <thead><tr><th>Zeit</th><th>Nutzer</th><th>Werkzeug</th><th>Mode</th><th>Entscheidung</th><th>Status</th><th>Dauer</th></tr></thead>
            <tbody>
              {list.map((a) => (
                <Fragment key={a.id}>
                  <tr onClick={() => setOpen(open === a.id ? null : a.id)} style={{ cursor: "pointer" }}>
                    <td>{dateTime(a.createdAt)}</td>
                    <td>{a.userName}</td>
                    <td className="mono">{a.tool}</td>
                    <td>{a.permissionMode}</td>
                    <td>{a.decision}</td>
                    <td>{a.status === "ok" ? "ok" : <span style={{ color: "#B3261E" }}>Fehler</span>}</td>
                    <td>{a.durationMs !== null ? `${(a.durationMs / 1000).toFixed(1)} s` : ""}</td>
                  </tr>
                  {open === a.id && (
                    <tr>
                      <td colSpan={7}>
                        <div className="mono-box">{JSON.stringify(a.input, null, 2)}</div>
                        <div className="mono-box" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{a.output}</div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list && list.length >= 100 && <div><button className="btn ghost sm" onClick={() => void load(list[list.length - 1]?.createdAt)}>Mehr laden</button></div>}
    </>
  );
}

type RunnerRow = Runner & { reportedLabels: string[]; managed: boolean; blocked: boolean; hasToken: boolean; address: string | null; load: number | null; threads: number; createdAt: string };

function boxApiFrom(coreUrl: string): string {
  try {
    return `${new URL(coreUrl.replace(/^ws/, "http")).origin}/box-api/`;
  } catch {
    return "";
  }
}

function runnerSnippet(id: string, token: string, coreUrl: string, labels: string[]): string {
  const privat = labels.includes("privat");
  return [
    "git clone <dein privates Repo> bibu-work && cd bibu-work",
    "cat > .env.runner <<'ENV'",
    `RUNNER_ID=${id}`,
    `RUNNER_TOKEN=${token}`,
    `CORE_URL=${coreUrl}`,
    `RUNNER_LABELS=${labels.join(",")}`,
    `EGRESS_CORE_API=${boxApiFrom(coreUrl)}`,
    "DOCKER_GUARD_TOKEN=<openssl rand -hex 24>",
    "BIBU_DATA_VOLUME=bibu-runner-data",
    "BOX_SUBNET_POOL=10.213.0.0/16",
    "BIBU_NET_PREFIX=10.216",
    `COMPOSE_PROFILES=${privat ? "" : "egress"}`,
    "ENV",
    "docker compose -f docker-compose.runner.yml --env-file .env.runner up -d --build",
  ].join(String.fromCharCode(10));
}

function RunnersTab() {
  const { toast } = useApp();
  const { confirm, node } = useConfirm();
  const [list, setList] = useState<RunnerRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<{ id: string; token: string; labels: string[] } | null>(null);
  const [coreUrl, setCoreUrl] = useState("ws://10.0.0.1:4001/runner/ws");
  const [labelsFor, setLabelsFor] = useState<RunnerRow | null>(null);
  const load = () => get<RunnerRow[]>("/admin/runners").then(setList);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, []);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <>
      {node}
      <div className="row-gap" style={{ marginBottom: 12 }}>
        <button className="btn solid sm" onClick={() => setAdding(true)}><Icon name="plus" />Runner hinzufügen</button>
        <span className="muted small">Runner verbinden sich selbst zum Core über dein privates Netz. Der Core öffnet keine Verbindung zu ihnen.</span>
      </div>
      {list && list.length === 0 && <Empty>Noch kein Runner.</Empty>}
      {list && list.length > 0 && (
        <div className="pg-list">
          {list.map((r) => (
            <Row
              key={r.id}
              main={
                <>
                  <span className={`status-dot ${r.blocked ? "failed" : r.connected ? "running" : "paused"}`} />
                  {r.name}
                  {r.labels.map((l) => <span key={l} className={`tag${l === "privat" ? " warn" : " soft"}`}>{l}</span>)}
                  {r.blocked && <span className="tag warn">Gesperrt</span>}
                  {!r.managed && <span className="tag soft">Bootstrap</span>}
                </>
              }
              sub={`${r.id} · ${r.connected ? `verbunden${r.address ? ` von ${r.address}` : ""}, Last ${r.load ?? 0}` : `zuletzt ${relTime(r.lastSeenAt)}`} · ${r.capabilities.filter((c) => !c.startsWith("backend:") && c !== "kvm" && c !== "cpu-virt").join(", ") || "keine Fähigkeiten"} · Backend ${r.capabilities.find((c) => c.startsWith("backend:"))?.slice(8) ?? "docker"} · KVM ${r.capabilities.includes("kvm") ? "verfügbar" : r.capabilities.includes("cpu-virt") ? "möglich, /dev/kvm nicht durchgereicht" : "nein"} · ${r.threads} Threads · ${r.boxes.filter((b) => b.running).length} Boxen laufen${r.version ? ` · Version ${r.version}` : ""}`}
              right={
                <Menu
                  align="right"
                  items={[
                    { label: "Labels ändern", icon: "edit", onClick: () => setLabelsFor(r) },
                    { label: "Neues Token", icon: "keys", onClick: () => confirm("Neues Token", "Das alte Token wird sofort ungültig und der Runner getrennt.", "Neues Token", () => void post<{ id: string; token: string }>(`/admin/runners/${r.id}/token`).then((x) => setCreated({ ...x, labels: r.labels }), (err: unknown) => toast(String(err)))) },
                    r.blocked
                      ? { label: "Entsperren", icon: "check", onClick: () => void act(() => patch(`/admin/runners/${r.id}`, { blocked: false }), "Entsperrt") }
                      : { label: "Sperren", icon: "x", onClick: () => confirm("Runner sperren", "Der Runner wird sofort getrennt und kann sich nicht mehr verbinden. Seine Threads bleiben an ihn gebunden.", "Sperren", () => void act(() => patch(`/admin/runners/${r.id}`, { blocked: true }), "Gesperrt")) },
                    { sep: true },
                    { label: "Entfernen", icon: "trash", danger: true, onClick: () => confirm("Runner entfernen", "Threads, die an diesen Runner gebunden sind, laufen danach nicht mehr.", "Entfernen", () => void act(() => del(`/admin/runners/${r.id}`), "Entfernt")) },
                  ]}
                  trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>}
                />
              }
            />
          ))}
        </div>
      )}
      <p className="pg-foot">Das Label privat bedeutet: kein Internet, keine Firecrawl und Browserless Werkzeuge, und nur private Projekte laufen dort. Alle anderen Runner bekommen keine privaten Projekte.</p>
      <FormDialog
        open={adding}
        title="Runner hinzufügen"
        okLabel="Token erzeugen"
        fields={[
          { key: "name", label: "Name", placeholder: "Zum Beispiel NAS im Keller", required: true },
          { key: "labels", label: "Labels, durch Komma getrennt", placeholder: "home, privat" },
        ]}
        onClose={() => setAdding(false)}
        onSubmit={async (v) => {
          const labels = (v.labels ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
          const r = await post<{ id: string; token: string }>("/admin/runners", { name: v.name, labels });
          setCreated({ ...r, labels });
          await load();
        }}
      />
      <FormDialog
        open={Boolean(labelsFor)}
        title={`Labels für ${labelsFor?.name ?? ""}`}
        okLabel="Speichern"
        fields={[{ key: "labels", label: "Labels, durch Komma getrennt", value: labelsFor?.labels.join(", ") ?? "" }]}
        onClose={() => setLabelsFor(null)}
        onSubmit={async (v) => {
          if (!labelsFor) return;
          await patch(`/admin/runners/${labelsFor.id}`, { labels: (v.labels ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean) });
          await load();
        }}
      />
      {created && (
        <div className="dlg open" onMouseDown={(e) => e.target === e.currentTarget && setCreated(null)}>
          <div className="dlg-card" role="dialog" aria-modal="true" style={{ ["--w" as string]: "640px" }}>
            <div className="dlg-head"><div className="dlg-title">Runner {created.id}</div></div>
            <div className="dlg-body">
              <p className="dlg-sub">Das Token wird nur jetzt angezeigt. Trage die Adresse ein, unter der der Runner den Core im privaten Netz erreicht (WireGuard, Tailscale oder LAN).</p>
              <label className="fld-l">
                <span>Core Adresse für Runner</span>
                <input className="fld mono" value={coreUrl} onChange={(e) => setCoreUrl(e.target.value)} />
              </label>
              <pre className="approval-input">{runnerSnippet(created.id, created.token, coreUrl, created.labels)}</pre>
            </div>
            <div className="dlg-foot">
              <button className="btn ghost" onClick={() => void navigator.clipboard?.writeText(runnerSnippet(created.id, created.token, coreUrl, created.labels)).then(() => toast("Kopiert"))}><Icon name="copy" />Kopieren</button>
              <button className="btn solid" onClick={() => setCreated(null)}>Fertig</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function AdminPage() {
  const { me } = useApp();
  const [tab, setTab] = useState<Tab>("users");
  if (me && me.user.role !== "admin") return <PageShell title="Admin"><Empty>Nur für Admins.</Empty></PageShell>;
  return (
    <PageShell title="Admin">
      <PageHead title="Admin" sub="Verwalte Nutzer, Einladungen, Modelle, Limits und sieh das Protokoll." />
      <Tabs<Tab> value={tab} options={[["users", "Nutzer"], ["invites", "Einladungen"], ["models", "Modelle"], ["safety", "Sicherheit"], ["audit", "Protokoll"], ["runners", "Runner"], ["inst", "Instanz"]]} onChange={setTab} />
      {tab === "users" && <UsersTab />}
      {tab === "invites" && <InvitesTab />}
      {tab === "models" && <ModelsTab />}
      {tab === "safety" && <SafetyTab />}
      {tab === "audit" && <AuditTab />}
      {tab === "runners" && <RunnersTab />}
      {tab === "inst" && <InstanceTab />}
    </PageShell>
  );
}
