"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { get, post, put } from "@/lib/api";
import { dateTime, jobStatusLabel } from "@/lib/format";
import type { PermissionMode, WorkflowParam, WorkflowStep } from "@/lib/types";
import type { Workflow, WorkflowRun } from "@/lib/workflows";
import { PageShell } from "@/components/PageShell";
import { Icon } from "@/components/Icon";
import { Seg, Switch } from "@/components/ui";
import { RunWorkflowDialog } from "@/components/RunWorkflowDialog";
import { WorkflowCanvas } from "@/components/WorkflowCanvas";
import { useApp } from "@/components/AppContext";

type Draft = { name: string; description: string; projectId: string | null; permissionMode: PermissionMode; params: WorkflowParam[]; steps: WorkflowStep[] };

const newId = () => Math.random().toString(36).slice(2, 10);
const blank: Draft = { name: "", description: "", projectId: null, permissionMode: "text", params: [], steps: [{ id: newId(), title: "", instruction: "", runnerLabels: [], script: "", projectId: null, position: null }] };

export default function WorkflowEditPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { projects, toast } = useApp();
  const isNew = id === "new";
  const [draft, setDraft] = useState<Draft | null>(isNew ? blank : null);
  const [saved, setSaved] = useState<Workflow | null>(null);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [run, setRun] = useState<Workflow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"list" | "canvas">("list");
  const [sel, setSel] = useState<string | null>(null);

  const liveRun = runs.find((r) => r.status === "running" || r.status === "queued" || r.status === "paused") ?? null;
  useEffect(() => {
    if (isNew || !liveRun) return;
    const t = setInterval(() => {
      void get<{ workflow: Workflow; runs: WorkflowRun[] }>(`/workflows/${id}`).then((r) => setRuns(r.runs));
    }, 2500);
    return () => clearInterval(t);
  }, [id, isNew, liveRun?.id]);

  useEffect(() => {
    if (isNew) return;
    get<{ workflow: Workflow; runs: WorkflowRun[] }>(`/workflows/${id}`).then((r) => {
      setSaved(r.workflow);
      setRuns(r.runs);
      setDraft({ name: r.workflow.name, description: r.workflow.description, projectId: r.workflow.projectId, permissionMode: r.workflow.permissionMode, params: r.workflow.params, steps: r.workflow.steps });
    });
  }, [id, isNew]);

  if (!draft) return <PageShell title="Workflow">{null}</PageShell>;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setStep = (i: number, patch: Partial<WorkflowStep>) => set({ steps: draft.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const setParam = (i: number, patch: Partial<WorkflowParam>) => set({ params: draft.params.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const move = (i: number, d: number) => {
    const next = [...draft.steps];
    const [s] = next.splice(i, 1);
    if (s) next.splice(i + d, 0, s);
    set({ steps: next });
  };

  const stateOf = (i: number): "run" | "done" | "" => (liveRun?.status === "running" && liveRun.currentStep === i ? "run" : liveRun !== null && liveRun.currentStep > i ? "done" : "");
  const addStep = () => {
    const nid = newId();
    set({ steps: [...draft.steps, { id: nid, title: "", instruction: "", runnerLabels: [], script: "", projectId: null, position: null }] });
    setSel(nid);
  };
  const stepCard = (s: WorkflowStep, i: number, inCanvas: boolean) => {
    const st = stateOf(i);
    const active = st === "run";
    const done = st === "done";
    return (
            <div className={`ed-step${active ? " run" : ""}${done ? " done" : ""}`} key={s.id}>
              <div className="ed-top">
                <span className="ed-n">{i + 1}</span>
                <input className="fld sm grow" placeholder="Titel des Schritts" value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} />
                {!inCanvas && <button className="icon-btn sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Nach oben"><Icon name="up" /></button>}
                {!inCanvas && <button className="icon-btn sm" disabled={i === draft.steps.length - 1} onClick={() => move(i, 1)} aria-label="Nach unten"><Icon name="up" className="flip" /></button>}
                <button className="icon-btn sm" disabled={draft.steps.length === 1} onClick={() => {
                    set({ steps: draft.steps.filter((_, j) => j !== i) });
                    if (sel === s.id) setSel(null);
                  }} aria-label="Löschen"><Icon name="trash" /></button>
              </div>
              <textarea className="fld area sm" placeholder={s.script.trim() ? "Beschreibung (das Skript läuft ohne Agent)" : "Anweisung für den Agenten"} value={s.instruction} onChange={(e) => setStep(i, { instruction: e.target.value })} />
              <details className="ed-more" open={s.runnerLabels.length > 0 || s.script.trim().length > 0 || s.projectId !== null}>
                <summary>Auf anderem Runner ausführen</summary>
                <div className="ed-grid">
                  <label className="fld-l">
                    <span>Runner Labels, durch Komma getrennt (zum Beispiel privat oder cloud). Der Schritt läuft dann in einem eigenen Thread, nur sein Ergebnis kommt hierher zurück.</span>
                    <input
                      className="fld sm mono"
                      placeholder="leer = in diesem Thread"
                      value={s.runnerLabels.join(", ")}
                      onChange={(e) => setStep(i, { runnerLabels: e.target.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean) })}
                    />
                  </label>
                  <label className="fld-l">
                    <span>Projekt mit den Dateien für diesen Schritt</span>
                    <select className="fld sm" value={s.projectId ?? ""} onChange={(e) => setStep(i, { projectId: e.target.value || null })}>
                      <option value="">Kein Projekt</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.private ? " (privat)" : ""}</option>)}
                    </select>
                  </label>
                  <label className="fld-l">
                    <span>Skript statt Agent. Läuft direkt in der Box, nur die Standardausgabe wird als Ergebnis übernommen. Parameter stehen als BIBU_PARAM_NAME bereit.</span>
                    <textarea className="fld area sm mono" placeholder="python3 auswertung.py" value={s.script} onChange={(e) => setStep(i, { script: e.target.value })} />
                  </label>
                </div>
              </details>
            </div>
    );
  };

  async function save(): Promise<Workflow | null> {
    if (!draft) return null;
    setBusy(true);
    setError(null);
    try {
      const body = { ...draft, steps: draft.steps.map((s) => ({ ...s, title: s.title.trim() || "Schritt" })) };
      const w = isNew ? await post<Workflow>("/workflows", body) : await put<Workflow>(`/workflows/${id}`, body);
      setSaved(w);
      toast("Gespeichert");
      if (isNew) router.replace(`/workflows/${w.id}`);
      return w;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell title={draft.name || "Neuer Workflow"}>
      <div className="ed-bar">
        <Link className="btn ghost sm" href="/workflows"><Icon name="chev" className="back" />Workflows</Link>
        <span className="ed-sp" />
        <button className="btn ghost sm" disabled={busy} onClick={() => void save()}>Speichern</button>
        <button
          className="btn solid sm"
          disabled={busy}
          onClick={async () => {
            const w = await save();
            if (w) setRun(w);
          }}
        >
          <Icon name="play" />Speichern und starten
        </button>
      </div>
      <div className="ed-meta">
        <input className="fld ed-title" placeholder="Name des Workflows" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        <textarea className="fld area" style={{ minHeight: 60 }} placeholder="Ziel und Zusammenhang, den der Agent bei jedem Schritt kennen soll" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
        <div className="ed-row">
          <span>Projekt</span>
          <select className="fld sm" value={draft.projectId ?? ""} onChange={(e) => set({ projectId: e.target.value || null })}>
            <option value="">Kein Projekt</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <span style={{ marginLeft: 12 }}>Mode</span>
          <Seg<PermissionMode> value={draft.permissionMode} options={[["text", "Text"], ["browser", "Browser"], ["full", "Voll"]]} onChange={(v) => set({ permissionMode: v })} />
        </div>
      </div>

      {liveRun && saved && (
        <div className="pg-card run-card">
          <div className="run-h">
            <span className="pg-card-t">{liveRun.status === "paused" ? "Lauf pausiert" : "Lauf aktiv"}</span>
            <span className="spacer" />
            {liveRun.threadId && <Link className="btn ghost sm" href={`/t/${liveRun.threadId}`} style={{ display: "inline-flex", alignItems: "center" }}>Thread öffnen</Link>}
          </div>
          {saved.steps.map((s, i) => {
            const st = i < liveRun.currentStep ? "done" : i === liveRun.currentStep ? (liveRun.status === "paused" ? "" : "run") : "";
            return (
              <div className="rs-row" key={s.id}>
                <span className={`rs-ic ${st}`}>{st === "done" && <Icon name="check" />}</span>
                <span className="item-text">{s.title}</span>
                <span className="rs-res">{st === "done" ? "Erledigt" : st === "run" ? "Läuft" : i === liveRun.currentStep ? "Pausiert" : "Wartet"}</span>
              </div>
            );
          })}
        </div>
      )}

      <h3 className="pg-h3">Parameter</h3>
      <div className="ed-list">
        {draft.params.map((p, i) => (
          <div className="ed-sub" key={i} style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr) auto auto" }}>
            <input className="fld sm grow" placeholder="Schlüssel, zum Beispiel monat" value={p.key} onChange={(e) => setParam(i, { key: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") })} />
            <input className="fld sm grow" placeholder="Beschriftung" value={p.label} onChange={(e) => setParam(i, { label: e.target.value })} />
            <label className="check"><Switch on={p.required} label="Pflicht" onChange={(v) => setParam(i, { required: v })} />Pflicht</label>
            <button className="icon-btn sm" onClick={() => set({ params: draft.params.filter((_, j) => j !== i) })} aria-label="Entfernen"><Icon name="trash" /></button>
            <input className="fld sm grow" style={{ gridColumn: "1 / -1" }} placeholder="Standardwert" value={p.defaultValue} onChange={(e) => setParam(i, { defaultValue: e.target.value })} />
          </div>
        ))}
        <div><button className="btn ghost sm" onClick={() => set({ params: [...draft.params, { key: `wert${draft.params.length + 1}`, label: "", defaultValue: "", required: false }] })}><Icon name="plus" />Parameter</button></div>
        <p className="pg-foot">In den Anweisungen mit {"{{schlüssel}}"} einsetzen. Auslöser liefern ihre Daten zusätzlich als {"{{payload}}"}.</p>
      </div>

      <div className="ed-bar" style={{ marginTop: 18 }}>
        <h3 className="pg-h3" style={{ margin: 0 }}>Schritte</h3>
        <span className="ed-sp" />
        <Seg<"list" | "canvas"> value={view} options={[["list", "Liste"], ["canvas", "Canvas"]]} onChange={(v) => {
          setView(v);
          if (v === "canvas" && !draft.steps.some((x) => x.id === sel)) setSel(draft.steps[0]?.id ?? null);
        }} />
      </div>
      {view === "list" ? (
        <div className="ed-list">
          {draft.steps.map((s, i) => stepCard(s, i, false))}
          <div><button className="btn ghost sm" onClick={addStep}><Icon name="plus" />Schritt</button></div>
        </div>
      ) : (
        <>
          <div className="ed-bar">
            <button className="btn ghost sm" onClick={addStep}><Icon name="plus" />Schritt</button>
            <button className="btn ghost sm" onClick={() => set({ steps: draft.steps.map((x) => ({ ...x, position: null })) })}>Anordnen</button>
            <span className="pg-note">Ziehe Schritte frei auf der Fläche, klicke einen an, um ihn zu bearbeiten.</span>
          </div>
          <WorkflowCanvas
            steps={draft.steps}
            selected={sel}
            stateOf={stateOf}
            onSelect={setSel}
            onMove={(sid, pos) => set({ steps: draft.steps.map((x) => (x.id === sid ? { ...x, position: pos } : x)) })}
          />
          <div className="cv-insp">
            {(() => {
              const i = draft.steps.findIndex((x) => x.id === sel);
              const st = draft.steps[i];
              return st ? stepCard(st, i, true) : <div className="pg-empty">Wähle einen Schritt im Canvas.</div>;
            })()}
          </div>
        </>
      )}
      {error && <div className="errline">{error}</div>}

      {!isNew && (
        <>
          <h3 className="pg-h3">Letzte Läufe</h3>
          {runs.length === 0 ? (
            <div className="pg-empty">Noch keine Läufe</div>
          ) : (
            <div className="pg-list">
              {runs.map((r) => (
                <div className="pg-row" key={r.id}>
                  <div className="pg-main">
                    <div className="pg-t"><span className={`status-dot ${r.status}`} />{dateTime(r.createdAt)}<span className="tag soft">{r.trigger}</span></div>
                    <div className="pg-sub">{jobStatusLabel[r.status] ?? r.status}, Schritt {Math.min(r.currentStep + 1, saved?.steps.length ?? 1)} von {saved?.steps.length ?? 0}</div>
                  </div>
                  <div className="pg-right">{r.threadId && <Link className="btn ghost sm" href={`/t/${r.threadId}`} style={{ display: "inline-flex", alignItems: "center" }}>Öffnen</Link>}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <RunWorkflowDialog wf={run} onClose={() => setRun(null)} />
    </PageShell>
  );
}
