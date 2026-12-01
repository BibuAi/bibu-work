"use client";

import { useCallback, useEffect, useState } from "react";
import { del, get, patch, post, put } from "@/lib/api";
import type { Decision, NotificationPrefs, ProviderId } from "@/lib/types";
import { useApp } from "./AppContext";
import { Seg, Switch } from "./ui";
import { MainHead } from "./Shell";
import { Bot } from "./auth/Bot";
import { BrandMark } from "./BrandMark";
import { BIBU_COLORS } from "@/lib/bibu";
import { SETTINGS_NAV, settingsSection } from "@/lib/settingsNav";
import { Icon } from "./Icon";
import { PolicyEditor, usePolicyRules, type PolicyMap } from "./PolicyEditor";
import { defaultPasskeyName, deletePasskey, listPasskeys, PasskeyCancelled, passkeysSupported, registerPasskey, renamePasskey, type Passkey } from "@/lib/passkey";

type ChatgptStatus = {
  connected: boolean;
  needsReconnect: boolean;
  email: string | null;
  plan: string | null;
  flow: { status: "pending"; userCode: string; verificationUrl: string; expiresAt: string } | { status: "error"; error: string } | null;
};


const KEYS: Array<[string, string]> = [
  ["Suchen", "Strg K"],
  ["Neuer Chat", "Strg N"],
  ["Seitenleiste ein- und ausblenden", "Strg B"],
  ["Nachricht senden", "Enter"],
  ["Neue Zeile", "Umschalt Enter"],
  ["Dialog schließen", "Esc"],
];

function ChatgptConnect({ onChange }: { onChange: () => void }) {
  const { toast } = useApp();
  const [st, setSt] = useState<ChatgptStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setSt(await get<ChatgptStatus>("/chatgpt")), []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (st?.flow?.status !== "pending") return;
    const t = setInterval(async () => {
      const next = await get<ChatgptStatus>("/chatgpt");
      setSt(next);
      if (next.connected) {
        toast("Mit ChatGPT verbunden");
        onChange();
      }
    }, 2500);
    return () => clearInterval(t);
  }, [st?.flow?.status, onChange, toast]);

  async function start() {
    setBusy(true);
    try {
      await post("/chatgpt/device");
      await load();
    } catch (err) {
      setSt((s) => (s ? { ...s, flow: { status: "error", error: err instanceof Error ? err.message : String(err) } } : s));
    } finally {
      setBusy(false);
    }
  }

  if (!st) return <div className="wait"><span className="spin" />Lädt…</div>;
  if (st.connected && st.flow?.status !== "pending")
    return (
      <div className="conn-box">
        <div className="okline"><Icon name="check" /><span>Verbunden{st.email ? ` als ${st.email}` : ""}{st.plan ? ` · ChatGPT ${st.plan}` : ""}</span></div>
        <button className="btn danger" style={{ width: "fit-content" }} onClick={async () => { await del("/chatgpt"); await load(); onChange(); toast("ChatGPT getrennt"); }}>Trennen</button>
      </div>
    );
  if (st.flow?.status === "pending")
    return (
      <div className="conn-box">
        <p>Öffne <a href={st.flow.verificationUrl} target="_blank" rel="noreferrer" className="mono" style={{ textDecoration: "underline" }}>{st.flow.verificationUrl.replace(/^https:\/\//, "")}</a> und gib diesen Code ein.</p>
        <div className="code">
          <span className="code-v">{st.flow.userCode}</span>
          <button className="btn ghost sm" onClick={() => { void navigator.clipboard?.writeText(st.flow && st.flow.status === "pending" ? st.flow.userCode : ""); toast("Code kopiert"); }}>Kopieren</button>
        </div>
        <div className="wait"><span className="spin" />Wartet auf Bestätigung…</div>
        <button className="btn link" style={{ width: "fit-content", paddingLeft: 0 }} onClick={async () => { await del("/chatgpt/device"); await load(); }}>Abbrechen</button>
      </div>
    );
  return (
    <div className="conn-box">
      <p>Melde dich mit deinem ChatGPT Konto an. Du bekommst einen Code, den du auf der Seite von OpenAI eingibst. BibuWork bekommt eine eigene Anmeldung, die verschlüsselt nur auf deinem Server liegt und nichts mit dem Codex CLI auf deinem Rechner teilt.</p>
      {st.needsReconnect && <div className="errline">Die bisherige Anmeldung stammte aus einer Codex Anmeldedatei und wird nicht mehr genutzt. Bitte einmal neu verbinden.</div>}
      {st.flow?.status === "error" && <div className="errline">{st.flow.error}</div>}
      <button className="btn solid" style={{ width: "fit-content" }} onClick={start} disabled={busy}>{busy ? "Fordere an…" : "Code anfordern"}</button>
    </div>
  );
}

function ModelPane() {
  const { me, reloadMe, toast } = useApp();
  const [provider, setProvider] = useState<ProviderId>(me?.settings.provider ?? me?.provider ?? "chatgpt");
  const [model, setModel] = useState(me?.settings.model ?? "");
  const [models, setModels] = useState<Array<{ id: string; name: string }>>([]);
  const [modelErr, setModelErr] = useState<string | null>(null);
  const [anthropicKey, setAnthropicKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(me?.settings.openaiBaseUrl ?? "");
  const [openaiKey, setOpenaiKey] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    get<{ models: Array<{ id: string; name: string }>; error: string | null }>(`/models?provider=${provider}`).then(
      (r) => {
        if (!alive) return;
        setModels(r.models);
        setModelErr(r.error);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [provider, me?.chatgpt.connected]);

  async function save() {
    setSaving(true);
    try {
      const body: Record<string, unknown> = { provider, model: model || null };
      if (anthropicKey) body.anthropicApiKey = anthropicKey;
      if (provider === "openai") body.openaiBaseUrl = baseUrl || null;
      if (openaiKey) body.openaiApiKey = openaiKey;
      await patch("/settings", body);
      setAnthropicKey("");
      setOpenaiKey("");
      await reloadMe();
      toast("Gespeichert");
    } finally {
      setSaving(false);
    }
  }

  const sameProvider = (me?.settings.provider ?? null) === provider;
  const defaultModel = provider === "anthropic" ? me?.instance.defaultModels.anthropic : provider === "openai" ? me?.instance.defaultModels.openai : (me?.instance.defaultModels.chatgpt ?? models[0]?.id);

  return (
    <>
      <div className="conn">
        <div className="conn-seg" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
          {([["chatgpt", "ChatGPT Konto"], ["anthropic", "Anthropic"], ["openai", "OpenAI kompatibel"]] as const).map(([v, l]) => (
            <button key={v} aria-pressed={provider === v} onClick={() => setProvider(v)}>{l}</button>
          ))}
        </div>
        {provider === "chatgpt" && <ChatgptConnect onChange={() => void reloadMe()} />}
        {provider === "anthropic" && (
          <div className="conn-box">
            <p>{me?.instance.hasAnthropic ? "Der Admin hat einen Anthropic Schlüssel hinterlegt. Du kannst ihn nutzen oder einen eigenen eintragen." : "Trage deinen Anthropic API Schlüssel ein."}</p>
            {(me?.instance.allowUserKeys ?? true) && (
              <label className="field"><span className="field-l">Eigener API Schlüssel {me?.settings.hasAnthropicKey ? "(gespeichert)" : ""}</span><input className="input mono" type="password" placeholder={me?.settings.hasAnthropicKey ? "•••••••• neu eintragen zum Ersetzen" : "sk-ant-…"} value={anthropicKey} onChange={(e) => setAnthropicKey(e.target.value)} autoComplete="off" /></label>
            )}
          </div>
        )}
        {provider === "openai" && (
          <div className="conn-box">
            <p>{me?.instance.hasOpenai ? "Der Admin hat eine OpenAI kompatible Adresse eingerichtet. Lass die Felder leer, um sie zu nutzen." : "Jede OpenAI kompatible Schnittstelle, zum Beispiel Ollama, LM Studio, OpenRouter oder vLLM."}</p>
            {(me?.instance.allowUserKeys ?? true) && (
              <>
                <label className="field"><span className="field-l">Basis-Adresse</span><input className="input mono" value={baseUrl} placeholder="https://api.beispiel.de/v1" onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} /></label>
                <label className="field"><span className="field-l">API Schlüssel {me?.settings.hasOpenaiKey ? "(gespeichert)" : ""}</span><input className="input mono" type="password" value={openaiKey} placeholder="sk-…" onChange={(e) => setOpenaiKey(e.target.value)} autoComplete="off" /></label>
              </>
            )}
          </div>
        )}
        <label className="field">
          <span className="field-l">Modell</span>
          <input className="input mono" list="model-list" value={sameProvider ? model : model} placeholder={defaultModel ? `Standard: ${defaultModel}` : "Modellname"} onChange={(e) => setModel(e.target.value)} spellCheck={false} />
          <datalist id="model-list">{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
          {modelErr && <span className="muted small">Modellliste: {modelErr}</span>}
        </label>
        {me?.providerProblem && <div className="errline">{me.providerProblem}</div>}
        <div><button className="btn solid" onClick={save} disabled={saving}>{saving ? "Speichert…" : "Speichern"}</button></div>
      </div>
    </>
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function NotifPane() {
  const { me, reloadMe, toast } = useApp();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(me?.settings.notifications ?? null);
  const [pushState, setPushState] = useState<"unsupported" | "off" | "on" | "denied">("off");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setPushState("unsupported");
    if (Notification.permission === "denied") return setPushState("denied");
    navigator.serviceWorker.getRegistration("/sw.js").then(async (reg) => {
      const sub = await reg?.pushManager.getSubscription();
      setPushState(sub ? "on" : "off");
    });
  }, []);
  if (!prefs) return null;

  async function save(next: NotificationPrefs) {
    setPrefs(next);
    await patch("/settings", { notifications: next });
    await reloadMe();
  }

  async function enablePush() {
    try {
      const { publicKey } = await get<{ publicKey: string | null }>("/push/key");
      if (!publicKey) throw new Error("Web Push ist auf dem Server nicht eingerichtet");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setPushState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await post("/push/subscribe", { endpoint: json.endpoint, keys: json.keys });
      setPushState("on");
      if (prefs) await save({ ...prefs, channels: { ...prefs.channels, push: true } });
      toast("Browser Benachrichtigungen aktiv");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Web Push fehlgeschlagen");
    }
  }

  async function disablePush() {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await post("/push/unsubscribe", { endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    setPushState("off");
  }

  const evRow = (k: keyof NotificationPrefs["events"], t: string, s: string) => (
    <div className="pref" key={k}>
      <div><div className="pref-t">{t}</div><div className="pref-s">{s}</div></div>
      <Switch on={prefs.events[k]} label={t} onChange={(v) => void save({ ...prefs, events: { ...prefs.events, [k]: v } })} />
    </div>
  );

  return (
    <>
      <p className="dlg-sub">Lass dich benachrichtigen, wenn BibuWork fertig ist, pausiert oder einen Fehler meldet.</p>
      <div>
        <div className="pref">
          <div><div className="pref-t">Browser</div><div className="pref-s">{pushState === "unsupported" ? "Dieser Browser unterstützt kein Web Push. Unter iOS zuerst zum Home Bildschirm hinzufügen." : pushState === "denied" ? "Im Browser blockiert. Erlaube Benachrichtigungen in den Seiteneinstellungen." : "Web Push auf diesem Gerät"}</div></div>
          {pushState === "on" ? <button className="btn ghost sm" onClick={disablePush}>Ausschalten</button> : <button className="btn solid sm" disabled={pushState !== "off"} onClick={enablePush}>Einschalten</button>}
        </div>
        <div className="pref">
          <div><div className="pref-t">ntfy</div><div className="pref-s">Nachrichten an ein ntfy Thema, zum Beispiel für das Handy</div></div>
          <Switch on={prefs.channels.ntfy} label="ntfy" onChange={(v) => void save({ ...prefs, channels: { ...prefs.channels, ntfy: v } })} />
        </div>
        {prefs.channels.ntfy && (
          <div className="form-grid" style={{ padding: "4px 0 12px" }}>
            <label className="field"><span className="field-l">Server</span><input className="input mono" value={prefs.ntfyUrl} onChange={(e) => setPrefs({ ...prefs, ntfyUrl: e.target.value })} onBlur={() => void save(prefs)} /></label>
            <label className="field"><span className="field-l">Thema</span><input className="input mono" value={prefs.ntfyTopic} placeholder="bibu-geheim-123" onChange={(e) => setPrefs({ ...prefs, ntfyTopic: e.target.value })} onBlur={() => void save(prefs)} /></label>
            <label className="field"><span className="field-l">Token (optional)</span><input className="input mono" type="password" value={prefs.ntfyToken} onChange={(e) => setPrefs({ ...prefs, ntfyToken: e.target.value })} onBlur={() => void save(prefs)} /></label>
          </div>
        )}
        <div className="pref">
          <div><div className="pref-t">E-Mail</div><div className="pref-s">{me?.instance.emailAvailable ? `An ${me.user.email}` : "Der Admin hat keinen SMTP Server eingerichtet"}</div></div>
          <Switch on={prefs.channels.email} label="E-Mail" onChange={(v) => void save({ ...prefs, channels: { ...prefs.channels, email: v } })} />
        </div>
      </div>
      <div>
        <div className="menu-label" style={{ padding: "6px 0" }}>Wann</div>
        {evRow("done", "Fertig", "Wenn ein Job abgeschlossen ist")}
        {evRow("approval", "Freigabe nötig", "Wenn ein Job auf deine Zustimmung wartet")}
        {evRow("paused", "Pausiert", "Bei Pause durch Fehlerschleife, Kostenspitze oder Budget")}
        {evRow("error", "Fehler", "Wenn ein Job scheitert")}
        {evRow("checkpoint", "Prüfpunkte", "Nach jedem Schritt eines Jobs")}
        {evRow("update", "Updates", "Sonstige Meldungen")}
      </div>
      <div><button className="btn ghost" onClick={async () => { await post("/notifications/test"); toast("Test gesendet"); }}>Test senden</button></div>
    </>
  );
}

function GeneralPane() {
  const { me, reloadMe } = useApp();
  if (!me) return null;
  return (
    <div>
      <div className="pref">
        <div><div className="pref-t">Memory nutzen</div><div className="pref-s">Gespeicherte Einträge fließen in jeden neuen Schritt ein</div></div>
        <Switch on={me.settings.memoryEnabled} label="Memory" onChange={async (v) => { await patch("/settings", { memoryEnabled: v }); await reloadMe(); }} />
      </div>
      <div className="pref">
        <div><div className="pref-t">Konto</div><div className="pref-s">{me.user.name} · {me.user.email} · {me.user.role === "admin" ? "Admin" : "Nutzer"}</div></div>
      </div>
    </div>
  );
}

function PasskeyPane() {
  const { toast } = useApp();
  const [list, setList] = useState<Passkey[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const supported = passkeysSupported();
  const load = useCallback(async () => {
    try {
      setList(await listPasskeys());
    } catch (err) {
      setList([]);
      toast(err instanceof Error ? err.message : "Passkeys konnten nicht geladen werden");
    }
  }, [toast]);
  useEffect(() => {
    void load();
  }, [load]);

  async function add() {
    setBusy(true);
    try {
      await registerPasskey(defaultPasskeyName());
      toast("Passkey gespeichert");
      await load();
    } catch (err) {
      if (!(err instanceof PasskeyCancelled)) toast(err instanceof Error ? err.message : "Passkey fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  async function rename(id: string) {
    const name = draft.trim();
    setEditing(null);
    if (!name) return;
    await renamePasskey(id, name);
    await load();
  }

  return (
    <>
      <p className="dlg-sub">Mit einem Passkey meldest du dich per Fingerabdruck, Gesicht oder Geräte-PIN an, ganz ohne Passwort. Er gilt nur für diese Adresse ({typeof location === "undefined" ? "" : location.host}).</p>
      <div>
        {list === null ? null : list.length === 0 ? (
          <div className="pref"><div className="pref-s">Noch kein Passkey gespeichert.</div></div>
        ) : (
          list.map((k) => (
            <div className="pref" key={k.id}>
              <div style={{ minWidth: 0, flex: 1 }}>
                {editing === k.id ? (
                  <input className="input" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => void rename(k.id)} onKeyDown={(e) => { if (e.key === "Enter") void rename(k.id); if (e.key === "Escape") setEditing(null); }} />
                ) : (
                  <div className="pref-t">{k.name || "Passkey"}</div>
                )}
                <div className="pref-s">
                  {k.createdAt ? `Angelegt am ${new Date(k.createdAt).toLocaleDateString("de-DE", { dateStyle: "medium" })}` : "Angelegt"}
                  {k.backedUp ? " · synchronisiert" : " · nur auf diesem Gerät"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn ghost sm" onClick={() => { setDraft(k.name ?? ""); setEditing(k.id); }}>Umbenennen</button>
                <button className="btn danger sm" onClick={async () => { if (!confirm(`Passkey „${k.name || "Passkey"}“ entfernen?`)) return; await deletePasskey(k.id); toast("Passkey entfernt"); await load(); }}>Entfernen</button>
              </div>
            </div>
          ))
        )}
      </div>
      <div>
        <button className="btn solid" onClick={add} disabled={busy || !supported}>{busy ? "Warte auf Passkey…" : "Passkey hinzufügen"}</button>
        {!supported && <p className="pref-s" style={{ marginTop: 8 }}>Dieser Browser oder diese Adresse unterstützt keine Passkeys. Öffne BibuWork über https.</p>}
      </div>
    </>
  );
}

function PolicyPane() {
  const { me, toast, reloadMe } = useApp();
  const rules = usePolicyRules();
  const [data, setData] = useState<{ user: PolicyMap; admin: PolicyMap; approvalTimeoutMinutes: number } | null>(null);
  const [killOwn, setKillOwn] = useState<string | null>(null);
  const load = useCallback(async () => {
    setData(await get<{ user: PolicyMap; admin: PolicyMap; approvalTimeoutMinutes: number }>("/policy"));
    setKillOwn((await get<{ ownId: string | null }>("/kill-switch")).ownId);
  }, []);
  useEffect(() => {
    void load();
  }, [load, me?.killSwitch.active]);
  if (!data) return null;
  const inherited = (key: string): Decision => data.admin[key] ?? rules.find((r) => r.key === key)?.default ?? "ask";
  async function save(next: PolicyMap) {
    if (!data) return;
    setData({ ...data, user: next });
    try {
      await put("/policy", { policy: next });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Speichern fehlgeschlagen");
      void load();
    }
  }
  return (
    <>
      <p className="dlg-sub">Bei externen Aktionen (Verbindungen, Plugins, Senden) fragt BibuWork vorher nach. Hier legst du fest, was erlaubt, erfragt oder verboten ist. Regeln im Chat gehen vor, Verbote des Admins gelten immer. Unbeantwortete Anfragen gelten nach {data.approvalTimeoutMinutes} Minuten als abgelehnt.</p>
      <PolicyEditor rules={rules} value={data.user} inherited={inherited} inheritLabel="Vorgabe" onChange={(n) => void save(n)} />
      <div className="pref">
        <div>
          <div className="pref-t">Kill Switch</div>
          <div className="pref-s">{me?.killSwitch.active ? `Aktiv${me.killSwitch.scope === "global" ? " für alle, nur der Admin hebt ihn auf" : ""}` : "Stoppt sofort alle deine Jobs und Boxen und sperrt neue Werkzeugaufrufe"}</div>
        </div>
        {me?.killSwitch.active ? (
          killOwn && <button className="btn solid sm" onClick={async () => { await del(`/kill-switch/${killOwn}`); toast("Aufgehoben"); await reloadMe(); }}>Aufheben</button>
        ) : (
          <button className="btn ghost sm kill-btn" onClick={async () => { await post("/kill-switch", { reason: "In den Einstellungen ausgelöst" }); toast("Alles gestoppt"); await reloadMe(); }}>Alles stoppen</button>
        )}
      </div>
    </>
  );
}

function LookPane() {
  const { prefs, setPrefs } = useApp();
  return (
    <div>
      <div className="pref">
        <div><div className="pref-t">Erscheinungsbild</div><div className="pref-s">Hell, dunkel oder wie dein Gerät eingestellt ist</div></div>
        <Seg value={prefs.theme} options={[["system", "System"], ["light", "Hell"], ["dark", "Dunkel"]]} onChange={(v) => setPrefs({ theme: v })} />
      </div>
      <div className="pref">
        <div><div className="pref-t">Schriftgröße</div><div className="pref-s">Gilt für die gesamte Oberfläche auf diesem Gerät</div></div>
        <Seg value={prefs.fs} options={[["Klein", "Klein"], ["Normal", "Normal"], ["Groß", "Groß"]]} onChange={(v) => setPrefs({ fs: v })} />
      </div>
      <div className="pref">
        <div><div className="pref-t">Arbeitsverlauf aufgeklappt</div><div className="pref-s">Zeigt die Schritte im Chat von Anfang an</div></div>
        <Switch on={prefs.autoOpen} label="Arbeitsverlauf aufgeklappt" onChange={(v) => setPrefs({ autoOpen: v })} />
      </div>
    </div>
  );
}


const SECTIONS: Record<string, { sub: string; render: () => React.ReactNode }> = {
  general: { sub: "Dein Konto und Memory.", render: () => <GeneralPane /> },
  passkeys: { sub: "Anmelden mit Fingerabdruck, Gesicht oder Geräte-PIN statt Passwort.", render: () => <PasskeyPane /> },
  model: { sub: "Wie sich BibuWork mit dem Modell verbindet. Schlüssel bleiben verschlüsselt im Core und gelangen nie in eine Box.", render: () => <ModelPane /> },
  policy: { sub: "Was der Agent einfach tun darf, wofür er fragt und was verboten ist.", render: () => <PolicyPane /> },
  notif: { sub: "Wann und auf welchem Weg sich BibuWork bei dir meldet.", render: () => <NotifPane /> },
  vault: { sub: "Logins, die deine Bots im Browser eintragen dürfen. Sie sehen nur den Namen, nie das Passwort. Alles liegt verschlüsselt im Core.", render: () => <VaultPane /> },
  look: { sub: "Bibu und Schrift auf diesem Gerät.", render: () => <><BibuPane /><LookPane /></> },
  api: { sub: "Zugänge für eigene Skripte und ein Kalender mit allen geplanten Routinen. Ein Token wird nur einmal angezeigt.", render: () => <TokensPane /> },
  keys: { sub: "Schneller arbeiten mit der Tastatur.", render: () => <div>{KEYS.map(([a, b]) => <div className="pref" key={a}><span className="pref-t">{a}</span><span className="kb">{b}</span></div>)}</div> },
};

function BibuPane() {
  const { prefs, setPrefs } = useApp();
  return (
    <div className="bibu-card">
      <div className="bibu-stage">
        <Bot size={104} mood="idle" />
      </div>
      <div className="bibu-opts">
        <div>
          <div className="pref-t">Farbe von Bibu</div>
          <div className="pref-s">Gilt für das Logo und Bibu im Chat.</div>
        </div>
        <div className="swatches" role="radiogroup" aria-label="Farbe von Bibu">
          {BIBU_COLORS.map((c) => (
            <button key={c.id} className="swatch" role="radio" aria-checked={prefs.bibu === c.id} title={c.name} onClick={() => setPrefs({ bibu: c.id })}>
              <BrandMark size={34} ball={c.ball} eye={c.eye} />
              <span>{c.name}</span>
            </button>
          ))}
        </div>
        <div className="pref bare">
          <div><div className="pref-t">Bibu bewegt sich</div><div className="pref-s">Umschauen, Blinzeln und die Animationen beim Arbeiten</div></div>
          <Switch on={prefs.bibuMotion} label="Bibu bewegt sich" onChange={(v) => setPrefs({ bibuMotion: v })} />
        </div>
      </div>
    </div>
  );
}

export function SettingsPage({ tab }: { tab: string }) {
  const id = settingsSection(tab);
  const meta = SETTINGS_NAV.flatMap((g) => g.items).find((i) => i.id === id)!;
  const section = SECTIONS[id]!;
  return (
    <main className="main">
      <MainHead>
        <span className="crumb">Einstellungen</span>
        <span className="sep">/</span>
        <span className="title">{meta.title}</span>
      </MainHead>
      <div className="page">
        <section className="set-page" key={id}>
          <h1 className="set-title">{meta.title}</h1>
          <p className="set-sub">{section.sub}</p>
          <div className="set-body">{section.render()}</div>
        </section>
      </div>
    </main>
  );
}

type VaultItem = { id: string; name: string; url: string | null; username: string | null; updatedAt: string };

function VaultPane() {
  const { toast } = useApp();
  const [list, setList] = useState<VaultItem[] | null>(null);
  const [form, setForm] = useState({ name: "", url: "", username: "", secret: "" });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => get<VaultItem[]>("/vault").then(setList), []);
  useEffect(() => {
    void load();
  }, [load]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.secret) return;
    setBusy(true);
    try {
      await post("/vault", { name: form.name.trim(), url: form.url.trim() || null, username: form.username.trim() || null, secret: form.secret });
      setForm({ name: "", url: "", username: "", secret: "" });
      await load();
      toast("Im Tresor gespeichert");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Speichern fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div>
        {list === null ? (
          <div className="pref"><span className="pref-s">Lädt …</span></div>
        ) : list.length === 0 ? (
          <div className="pref"><span className="pref-s">Noch leer. Ohne Eintrag fragt ein Bot dich, ob du den Login im Browser selbst übernimmst.</span></div>
        ) : (
          list.map((v) => (
            <div className="pref" key={v.id}>
              <div>
                <div className="pref-t">{v.name}</div>
                <div className="pref-s">{[v.username, v.url].filter(Boolean).join(" · ") || "Nur Geheimnis"}</div>
              </div>
              <button className="icon-btn sm" aria-label="Löschen" title="Löschen" onClick={() => void del(`/vault/${v.id}`).then(load)}><Icon name="trash" /></button>
            </div>
          ))
        )}
      </div>
      <form className="conn vault-form" onSubmit={(e) => void save(e)}>
        <div className="pref-t">Neuer Eintrag</div>
        <div className="form-grid">
          <label className="field"><span className="field-l">Name, zum Beispiel github</span><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label className="field"><span className="field-l">Adresse (optional)</span><input className="input" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://" /></label>
          <label className="field"><span className="field-l">Benutzername (optional)</span><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="off" /></label>
          <label className="field"><span className="field-l">Passwort oder Geheimnis</span><input className="input" type="password" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} autoComplete="new-password" required /></label>
        </div>
        <div><button className="btn solid" disabled={busy || !form.name.trim() || !form.secret}>Speichern</button></div>
      </form>
    </>
  );
}

type ApiToken = { id: string; name: string; scope: "api" | "ical"; lastUsedAt: string | null; createdAt: string };

function TokensPane() {
  const { toast } = useApp();
  const [list, setList] = useState<ApiToken[] | null>(null);
  const [fresh, setFresh] = useState<{ token: string; url: string | null; scope: "api" | "ical" } | null>(null);
  const [name, setName] = useState("");
  const load = useCallback(() => get<ApiToken[]>("/tokens").then(setList), []);
  useEffect(() => {
    void load();
  }, [load]);
  const create = async (scope: "api" | "ical") => {
    try {
      const r = await post<ApiToken & { token: string; url: string | null }>("/tokens", { name: scope === "ical" ? "Kalender" : name.trim() || "Skript", scope });
      setFresh({ token: r.token, url: r.url, scope });
      setName("");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Anlegen fehlgeschlagen");
    }
  };
  const origin = typeof location !== "undefined" ? location.origin : "";
  return (
    <>
      {fresh && (
        <div className="conn">
          <div className="pref-t">{fresh.scope === "ical" ? "Kalender abonnieren" : "Dein neues Token"}</div>
          <div className="pref-s">{fresh.scope === "ical" ? "Diese Adresse in Apple Kalender, Google Kalender oder Outlook als Abo hinzufügen." : "Kopier es jetzt, es wird nicht noch einmal angezeigt."}</div>
          <div className="mono-box">{fresh.url ?? fresh.token}</div>
          <div className="row-gap">
            <button className="btn solid sm" onClick={() => void navigator.clipboard?.writeText(fresh.url ?? fresh.token).then(() => toast("Kopiert"))}>Kopieren</button>
            <button className="btn sm" onClick={() => setFresh(null)}>Fertig</button>
          </div>
          {fresh.scope === "api" && (
            <pre className="mono-box">{`curl -X POST ${origin}/api/threads/<chat-id>/messages \\\n  -H "Authorization: Bearer ${fresh.token.slice(0, 14)}…" \\\n  -H "content-type: application/json" \\\n  -d '{"text": "Fass mir die Mails von heute zusammen", "fileIds": []}'`}</pre>
          )}
        </div>
      )}
      <div>
        {list === null ? (
          <div className="pref"><span className="pref-s">Lädt …</span></div>
        ) : list.length === 0 ? (
          <div className="pref"><span className="pref-s">Noch keine Zugänge.</span></div>
        ) : (
          list.map((t) => (
            <div className="pref" key={t.id}>
              <div>
                <div className="pref-t">{t.name}</div>
                <div className="pref-s">{t.scope === "ical" ? "Kalender Feed" : "API Token"} · {t.lastUsedAt ? `zuletzt genutzt ${new Date(t.lastUsedAt).toLocaleString("de-DE")}` : "noch nie genutzt"}</div>
              </div>
              <button className="icon-btn sm" aria-label="Widerrufen" title="Widerrufen" onClick={() => void del(`/tokens/${t.id}`).then(load)}><Icon name="trash" /></button>
            </div>
          ))
        )}
      </div>
      <div className="conn">
        <div className="pref-t">Neuer Zugang</div>
        <div className="row-gap">
          <input className="input" style={{ maxWidth: 260 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, zum Beispiel Heimserver" />
          <button className="btn solid" onClick={() => void create("api")}>API Token anlegen</button>
          <button className="btn" onClick={() => void create("ical")}>Kalender Link anlegen</button>
        </div>
        <div className="pref-s">Mit einem API Token können Skripte alles, was du in der App kannst: Nachrichten schicken, Chats lesen, Workflows starten. Gib es nicht weiter.</div>
      </div>
    </>
  );
}
