"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { del, get, post, put } from "@/lib/api";
import { dateTime, relTime } from "@/lib/format";
import type { AutomationTarget, PermissionMode } from "@/lib/types";
import type { Workflow } from "@/lib/workflows";
import { PageShell } from "@/components/PageShell";
import { Icon } from "@/components/Icon";
import { Dialog, Empty, Menu, PageHead, Row, Seg, Switch, Tabs, useConfirm } from "@/components/ui";
import { useApp } from "@/components/AppContext";

type Kind = "cron" | "webhook" | "wake" | "watch_mail" | "watch_folder";
type Automation = {
  id: string;
  kind: Kind;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  hasSecret: boolean;
  target: AutomationTarget | null;
  createdBy: "user" | "agent";
  webhookUrl: string | null;
  webhookSecret?: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastError: string | null;
  runCount: number;
};

type Tab = "sched" | "hooks" | "watch" | "wake";
const tabKinds: Record<Tab, Kind[]> = { sched: ["cron"], hooks: ["webhook"], watch: ["watch_mail", "watch_folder"], wake: ["wake"] };
const tabSub: Record<Tab, string> = {
  sched: "Aufgaben, die zu festen Zeiten laufen.",
  hooks: "Starte Aufgaben von außen über eine Adresse.",
  watch: "Beobachten Postfächer und Ordner und melden sich bei Neuem.",
  wake: "Threads, die sich später von selbst melden.",
};

const CRON_PRESETS: Array<[string, string]> = [
  ["0 8 * * *", "Täglich 8 Uhr"],
  ["0 8 * * 1", "Montags 8 Uhr"],
  ["0 * * * *", "Stündlich"],
  ["*/15 * * * *", "Alle 15 Minuten"],
  ["0 18 * * 1-5", "Werktags 18 Uhr"],
];

function describe(a: Automation, threads: Array<{ id: string; title: string }>): string {
  const c = a.config;
  if (a.kind === "cron") return `${CRON_PRESETS.find((p) => p[0] === c.cron)?.[1] ?? `Cron ${String(c.cron)}`} (${String(c.timezone)})`;
  if (a.kind === "watch_mail") return `Postfach ${String(c.user)} auf ${String(c.host)}, alle ${String(c.intervalMinutes)} min${c.fromFilter ? `, von ${String(c.fromFilter)}` : ""}${c.subjectFilter ? `, Betreff ${String(c.subjectFilter)}` : ""}`;
  if (a.kind === "watch_folder") return `Ordner ${String(c.path)}${c.pattern ? `, Muster ${String(c.pattern)}` : ""}, alle ${String(c.intervalMinutes)} min`;
  if (a.kind === "wake") return `Thread „${threads.find((t) => t.id === c.threadId)?.title ?? "gelöscht"}“, ${dateTime(String(c.at))}`;
  return "";
}

type Draft = {
  id: string | null;
  kind: Kind;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  targetType: "thread" | "workflow";
  prompt: string;
  projectId: string | null;
  permissionMode: PermissionMode;
  threadId: string | null;
  quiet: boolean;
  workflowId: string;
  params: Record<string, string>;
};

function defaultConfig(kind: Kind): Record<string, unknown> {
  if (kind === "cron") return { cron: "0 8 * * *", timezone: "Europe/Berlin" };
  if (kind === "watch_mail") return { host: "", port: 993, secure: true, user: "", password: "", mailbox: "INBOX", fromFilter: "", subjectFilter: "", allowSelfSigned: false, intervalMinutes: 5 };
  if (kind === "watch_folder") return { path: "", pattern: "", intervalMinutes: 1 };
  if (kind === "wake") {
    const d = new Date(Date.now() + 3600_000);
    d.setSeconds(0, 0);
    return { at: d.toISOString(), threadId: "", note: "" };
  }
  return {};
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Editor({ draft, setDraft, onClose, onSaved, workflows }: { draft: Draft; setDraft: (d: Draft) => void; onClose: () => void; onSaved: () => void; workflows: Workflow[] }) {
  const { projects, threads, toast } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const c = draft.config;
  const setC = (patch: Record<string, unknown>) => setDraft({ ...draft, config: { ...c, ...patch } });
  const wf = workflows.find((w) => w.id === draft.workflowId);

  function body() {
    const target =
      draft.targetType === "workflow"
        ? { type: "workflow", workflowId: draft.workflowId, params: draft.params }
        : { type: "thread", prompt: draft.prompt, projectId: draft.projectId, permissionMode: draft.permissionMode, threadId: draft.threadId, quiet: draft.quiet };
    const config = { ...c };
    if (draft.kind === "watch_mail" && !config.password) delete config.password;
    return { kind: draft.kind, name: draft.name, enabled: draft.enabled, config, target: draft.kind === "wake" ? undefined : target };
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (draft.id) await put(`/automations/${draft.id}`, body());
      else await post("/automations", body());
      toast("Gespeichert");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function testMail() {
    setBusy(true);
    try {
      const r = await post<{ ok: boolean; error: string | null; count: number }>(`/automations/test-mail${draft.id ? `?id=${draft.id}` : ""}`, body());
      toast(r.ok ? `Verbunden, ${r.count} Nachrichten im Ordner` : `Fehler: ${r.error}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const title = { cron: "Zeitplan", webhook: "Webhook", wake: "Wake up", watch_mail: "Mail Beobachter", watch_folder: "Ordner Beobachter" }[draft.kind];

  return (
    <Dialog
      open
      title={`${draft.id ? "" : "Neu: "}${title}`}
      onClose={onClose}
      width={600}
      footer={
        <>
          {draft.kind === "watch_mail" && <button className="btn ghost" disabled={busy} onClick={() => void testMail()} style={{ marginRight: "auto" }}>Verbindung testen</button>}
          <button className="btn ghost" onClick={onClose}>Abbrechen</button>
          <button className="btn solid" disabled={busy} onClick={() => void save()}>{draft.id ? "Speichern" : "Anlegen"}</button>
        </>
      }
    >
      <div className="dlg-body">
        <label className="fld-l"><span>Name</span><input className="fld" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Zum Beispiel Wochenbericht" autoFocus /></label>
        {draft.kind === "cron" && (
          <>
            <div className="form-grid">
              <label className="fld-l"><span>Zeitplan (Cron)</span><input className="fld mono" value={String(c.cron)} onChange={(e) => setC({ cron: e.target.value })} /></label>
              <label className="fld-l"><span>Zeitzone</span><input className="fld" value={String(c.timezone)} onChange={(e) => setC({ timezone: e.target.value })} /></label>
            </div>
            <div className="q-opts" style={{ marginTop: 0 }}>{CRON_PRESETS.map(([v, l]) => <button key={v} className="q-opt" onClick={() => setC({ cron: v })}>{l}</button>)}</div>
          </>
        )}
        {draft.kind === "webhook" && <p className="dlg-sub">Nach dem Anlegen bekommst du eine Adresse. Ein POST mit JSON startet die Aufgabe, die Daten stehen dem Agenten zur Verfügung und lassen sich mit {"{{feld}}"} einsetzen.</p>}
        {draft.kind === "webhook" && (
          <label className="check-row">
            <input type="checkbox" checked={Boolean(c.requireSignature)} onChange={(e) => setC({ requireSignature: e.target.checked })} />
            <span>
              Nur signierte Aufrufe annehmen
              <span className="muted small"> · Header X-Bibu-Signature (oder X-Hub-Signature-256 von GitHub) mit sha256= und dem HMAC des Bodys; doppelte Zustellungen (X-Bibu-Delivery, Idempotency-Key) laufen nur einmal</span>
            </span>
          </label>
        )}
        {draft.kind === "watch_mail" && (
          <>
            <p className="dlg-sub">IMAP Postfach. Für Proton Mail die Hydroxide Bridge nutzen (Host der Bridge, Port 1143, ohne TLS, Bridge Passwort).</p>
            <div className="form-grid">
              <label className="fld-l"><span>IMAP Server</span><input className="fld" value={String(c.host)} onChange={(e) => setC({ host: e.target.value })} placeholder="imap.beispiel.de" /></label>
              <label className="fld-l"><span>Port</span><input className="fld" type="number" value={Number(c.port)} onChange={(e) => setC({ port: Number(e.target.value) })} /></label>
              <label className="fld-l"><span>Benutzer</span><input className="fld" value={String(c.user)} onChange={(e) => setC({ user: e.target.value })} autoComplete="off" /></label>
              <label className="fld-l"><span>Passwort {draft.id ? "(leer lassen zum Behalten)" : ""}</span><input className="fld" type="password" value={String(c.password ?? "")} onChange={(e) => setC({ password: e.target.value })} autoComplete="new-password" /></label>
              <label className="fld-l"><span>Ordner</span><input className="fld" value={String(c.mailbox)} onChange={(e) => setC({ mailbox: e.target.value })} /></label>
              <label className="fld-l"><span>Intervall (Minuten)</span><input className="fld" type="number" min={1} value={Number(c.intervalMinutes)} onChange={(e) => setC({ intervalMinutes: Number(e.target.value) })} /></label>
              <label className="fld-l"><span>Nur von (enthält)</span><input className="fld" value={String(c.fromFilter)} onChange={(e) => setC({ fromFilter: e.target.value })} /></label>
              <label className="fld-l"><span>Nur Betreff (enthält)</span><input className="fld" value={String(c.subjectFilter)} onChange={(e) => setC({ subjectFilter: e.target.value })} /></label>
            </div>
            <div className="row-gap">
              <label className="check"><Switch on={Boolean(c.secure)} label="TLS" onChange={(v) => setC({ secure: v })} />TLS</label>
              <label className="check"><Switch on={Boolean(c.allowSelfSigned)} label="Eigenes Zertifikat" onChange={(v) => setC({ allowSelfSigned: v })} />Eigenes Zertifikat erlauben</label>
            </div>
            <p className="pg-foot">Felder im Prompt: {"{{von}} {{betreff}} {{text}} {{datum}} {{anhaenge}}"}.</p>
          </>
        )}
        {draft.kind === "watch_folder" && (
          <>
            <div className="form-grid">
              <label className="fld-l"><span>Ordner</span>
                <select className="fld" value={String(c.path)} onChange={(e) => setC({ path: e.target.value })}>
                  <option value="">Bitte wählen</option>
                  {projects.map((p) => <option key={p.id} value={`projects/${p.id}`}>Bot {p.name}</option>)}
                  {projects.map((p) => <option key={`${p.id}-in`} value={`projects/${p.id}/eingang`}>Bot {p.name} / eingang</option>)}
                </select>
              </label>
              <label className="fld-l"><span>Muster (enthält, optional)</span><input className="fld" value={String(c.pattern)} onChange={(e) => setC({ pattern: e.target.value })} placeholder=".pdf" /></label>
              <label className="fld-l"><span>Intervall (Minuten)</span><input className="fld" type="number" min={1} value={Number(c.intervalMinutes)} onChange={(e) => setC({ intervalMinutes: Number(e.target.value) })} /></label>
            </div>
            <p className="pg-foot">Neue oder geänderte Dateien starten die Aufgabe. Die Liste steht als {"{{dateien}}"} zur Verfügung.</p>
          </>
        )}
        {draft.kind === "wake" && (
          <>
            <label className="fld-l"><span>Thread</span>
              <select className="fld" value={String(c.threadId)} onChange={(e) => setC({ threadId: e.target.value })}>
                <option value="">Bitte wählen</option>
                {threads.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </label>
            <label className="fld-l"><span>Zeitpunkt</span><input className="fld" type="datetime-local" value={toLocalInput(String(c.at))} onChange={(e) => setC({ at: new Date(e.target.value).toISOString() })} /></label>
            <label className="fld-l"><span>Was dann zu tun ist</span><textarea className="fld area" value={String(c.note)} onChange={(e) => setC({ note: e.target.value })} /></label>
          </>
        )}
        {draft.kind !== "wake" && (
          <>
            <div className="menu-label" style={{ padding: "4px 0 0" }}>Was passiert</div>
            <div className="conn-seg">
              <button aria-pressed={draft.targetType === "thread"} onClick={() => setDraft({ ...draft, targetType: "thread" })}>Aufgabe im Thread</button>
              <button aria-pressed={draft.targetType === "workflow"} onClick={() => setDraft({ ...draft, targetType: "workflow" })}>Workflow starten</button>
            </div>
            {draft.targetType === "thread" ? (
              <>
                <label className="fld-l"><span>Anweisung</span><textarea className="fld area" value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} placeholder="Was soll BibuWork tun?" /></label>
                <div className="form-grid">
                  <label className="fld-l"><span>Bot</span>
                    <select className="fld" value={draft.projectId ?? ""} onChange={(e) => setDraft({ ...draft, projectId: e.target.value || null })}>
                      <option value="">Haupt-Bot</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="fld-l"><span>Thread</span>
                    <select className="fld" value={draft.threadId ?? ""} onChange={(e) => setDraft({ ...draft, threadId: e.target.value || null })}>
                      <option value="">Jedes Mal neu</option>
                      {threads.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                    </select>
                  </label>
                </div>
                <label className="check-row">
                  <input type="checkbox" checked={draft.quiet} onChange={(e) => setDraft({ ...draft, quiet: e.target.checked })} />
                  <span>
                    Still laufen
                    <span className="muted small"> · der Bot meldet sich nur, wenn es etwas Neues gibt; sonst bleibt der Chat ruhig</span>
                  </span>
                </label>
              </>
            ) : (
              <>
                <label className="fld-l"><span>Workflow</span>
                  <select className="fld" value={draft.workflowId} onChange={(e) => setDraft({ ...draft, workflowId: e.target.value, params: {} })}>
                    <option value="">Bitte wählen</option>
                    {workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </label>
                {wf?.params.map((p) => (
                  <label className="fld-l" key={p.key}><span>{p.label}</span><input className="fld" value={draft.params[p.key] ?? p.defaultValue} onChange={(e) => setDraft({ ...draft, params: { ...draft.params, [p.key]: e.target.value } })} /></label>
                ))}
              </>
            )}
          </>
        )}
        {error && <div className="errline">{error}</div>}
      </div>
    </Dialog>
  );
}

export default function AutomationsPage() {
  const { threads, toast } = useApp();
  const [tab, setTab] = useState<Tab>("sched");
  const [list, setList] = useState<Automation[] | null>(null);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const { confirm, node } = useConfirm();
  const load = () => get<Automation[]>("/automations").then(setList);
  useEffect(() => {
    void load();
    void get<Workflow[]>("/workflows").then(setWorkflows);
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, []);
  const shown = useMemo(() => (list ?? []).filter((a) => tabKinds[tab].includes(a.kind)), [list, tab]);

  const open = (kind: Kind, a?: Automation) => {
    const t = a?.target;
    setDraft({
      id: a?.id ?? null,
      kind,
      name: a?.name ?? "",
      enabled: a?.enabled ?? true,
      config: a ? { ...defaultConfig(kind), ...a.config, password: "" } : defaultConfig(kind),
      targetType: t?.type === "workflow" ? "workflow" : "thread",
      prompt: t?.type === "thread" ? t.prompt : "",
      projectId: t?.type === "thread" ? t.projectId : null,
      permissionMode: t?.type === "thread" ? t.permissionMode : "text",
      threadId: t?.type === "thread" ? t.threadId : null,
      quiet: t?.type === "thread" ? Boolean((t as { quiet?: boolean }).quiet) : false,
      workflowId: t?.type === "workflow" ? t.workflowId : "",
      params: t?.type === "workflow" ? t.params : {},
    });
  };

  const newButton =
    tab === "watch" ? (
      <Menu
        align="right"
        items={[
          { label: "Postfach (IMAP)", icon: "mail", onClick: () => open("watch_mail") },
          { label: "Ordner", icon: "folder", onClick: () => open("watch_folder") },
        ]}
        trigger={({ onClick }) => <button className="btn solid" onClick={onClick}>Neu</button>}
      />
    ) : (
      <button className="btn solid" onClick={() => open(tab === "sched" ? "cron" : tab === "hooks" ? "webhook" : "wake")}>Neu</button>
    );

  return (
    <PageShell title="Automatisierungen">
      <PageHead title="Automatisierungen" sub={tabSub[tab]} actions={newButton} />
      <Tabs<Tab> value={tab} options={[["sched", "Zeitpläne"], ["hooks", "Webhooks"], ["watch", "Beobachter"], ["wake", "Wake-ups"]]} onChange={setTab} />
      {list === null ? null : shown.length === 0 ? (
        <Empty>Noch nichts vorhanden.</Empty>
      ) : (
        <div className="pg-list">
          {shown.map((a) => (
            <Row
              key={a.id}
              main={
                <>
                  {a.kind === "watch_mail" ? <Icon name="mail" /> : a.kind === "watch_folder" ? <Icon name="folder" /> : null}
                  {a.name}
                  {a.createdBy === "agent" && <span className="tag soft">Von Bibu erstellt</span>}
                  {a.lastError && <span className="tag warn">Fehler</span>}
                </>
              }
              sub={
                <>
                  {a.kind === "webhook" && a.webhookUrl ? <span className="mono">{a.webhookUrl}</span> : describe(a, threads)}
                  {a.target?.type === "workflow" && <> · Workflow {workflows.find((w) => w.id === (a.target as { workflowId: string }).workflowId)?.name ?? ""}</>}
                  <br />
                  {a.enabled && a.nextRunAt ? `Nächster Lauf ${relTime(a.nextRunAt)}. ` : ""}
                  {a.lastRunAt ? `Zuletzt ${relTime(a.lastRunAt)}, ${a.runCount} Läufe.` : "Noch nicht gelaufen."}
                  {a.lastError && <span className="errline" style={{ display: "block" }}>{a.lastError}</span>}
                </>
              }
              right={
                <>
                  {a.webhookSecret && (
                    <button className="icon-btn sm" title="Geheimnis zum Signieren kopieren" aria-label="Geheimnis kopieren" onClick={() => { void navigator.clipboard?.writeText(a.webhookSecret ?? ""); toast("Geheimnis kopiert"); }}><Icon name="keys" /></button>
                  )}
                  {a.webhookUrl && (
                    <button className="icon-btn sm" title="Adresse kopieren" aria-label="Adresse kopieren" onClick={() => { void navigator.clipboard?.writeText(a.webhookUrl ?? ""); toast("Adresse kopiert"); }}><Icon name="copy" /></button>
                  )}
                  <Switch on={a.enabled} label="Aktiv" onChange={async () => { try { await post(`/automations/${a.id}/toggle`); await load(); } catch (err) { toast(err instanceof Error ? err.message : String(err)); } }} />
                  <Menu
                    align="right"
                    items={[
                      { label: a.kind === "wake" ? "Jetzt wecken" : "Jetzt ausführen", icon: "play", onClick: async () => { try { await post(`/automations/${a.id}/run`); toast("Gestartet"); setTimeout(() => void load(), 2500); } catch (err) { toast(err instanceof Error ? err.message : String(err)); } } },
                      { label: "Bearbeiten", icon: "edit", onClick: () => open(a.kind, a) },
                      ...(a.kind === "wake" && typeof a.config.threadId === "string" ? [{ label: "Thread öffnen", icon: "chat" as const, onClick: () => { location.href = `/t/${String(a.config.threadId)}`; } }] : []),
                      { sep: true },
                      { label: "Löschen", icon: "trash", danger: true, onClick: () => confirm("Löschen", `„${a.name}“ wird gelöscht.`, "Löschen", () => void del(`/automations/${a.id}`).then(load)) },
                    ]}
                    trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>}
                  />
                </>
              }
            />
          ))}
        </div>
      )}
      {tab === "hooks" && <p className="pg-foot">Beispiel: <span className="mono">curl -X POST -H "content-type: application/json" -d {"'{\"text\":\"Hallo\"}'"} ADRESSE</span></p>}
      {tab === "wake" && <p className="pg-foot">Der Agent kann sich auch selbst wecken. Solche Einträge sind mit „Von Bibu erstellt“ markiert. <Link href="/monitor" style={{ textDecoration: "underline" }}>Laufende Jobs im Monitor</Link></p>}
      {draft && <Editor draft={draft} setDraft={setDraft} onClose={() => setDraft(null)} onSaved={() => void load()} workflows={workflows} />}
      {node}
    </PageShell>
  );
}
