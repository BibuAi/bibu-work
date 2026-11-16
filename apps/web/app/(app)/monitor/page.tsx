"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { del, get, post } from "@/lib/api";
import { dateTime, jobStatusLabel, money, relTime, tokens } from "@/lib/format";
import type { CheckpointDTO, JobDTO } from "@/lib/types";
import { PageShell } from "@/components/PageShell";
import { Icon } from "@/components/Icon";
import { Empty, PageHead, useConfirm } from "@/components/ui";
import { useApp } from "@/components/AppContext";

type MonitorJob = JobDTO & { threadTitle: string };
type Monitor = { active: MonitorJob[]; recent: MonitorJob[]; runners: Array<{ id: string; name: string; labels: string[]; capabilities: string[] }> };
type Detail = { job: JobDTO; checkpoints: CheckpointDTO[]; log: Array<{ id: string; tool: string; status: string; decision: string; durationMs: number | null; output: string | null; input: unknown; createdAt: string }> };

function JobCard({ j, open, onToggle, onControl }: { j: MonitorJob; open: boolean; onToggle: () => void; onControl: (a: "pause" | "resume" | "cancel") => void }) {
  const [d, setD] = useState<Detail | null>(null);
  useEffect(() => {
    if (open) void get<Detail>(`/monitor/jobs/${j.id}`).then(setD);
  }, [open, j.id, j.step, j.status]);
  const live = j.status === "running" || j.status === "queued";
  return (
    <div className={`pg-item${open ? " open" : ""}`}>
      <div className="pg-row">
        <div className="pg-main">
          <div className="pg-t">
            <span className={`status-dot ${j.status}`} />
            <button className="pg-name" aria-expanded={open} onClick={onToggle}><Icon name="chev" className="pg-chev" />{j.threadTitle || j.title}</button>
            <span className="tag soft">{j.kind}</span>
            {j.status === "paused" && <span className="tag warn">Pausiert</span>}
            {j.status === "waiting" && <span className="tag warn">Wartet auf Freigabe</span>}
          </div>
          <div className="pg-sub">
            {jobStatusLabel[j.status]} · Schritt {j.step} von {j.maxSteps} · {money(j.costUsd)} · {tokens(j.inputTokens + j.outputTokens)} Tokens · {relTime(j.startedAt ?? j.createdAt)}
            {j.pauseReason && <span style={{ display: "block", color: "var(--warn)" }}>{j.pauseReason}</span>}
            {j.error && <span className="errline" style={{ display: "block" }}>{j.error}</span>}
          </div>
        </div>
        <div className="pg-right">
          {live && <button className="btn ghost sm" onClick={() => onControl("pause")}><Icon name="pause" />Pause</button>}
          {j.status === "paused" && <button className="btn solid sm" onClick={() => onControl("resume")}><Icon name="play" />Fortsetzen</button>}
          {(live || j.status === "paused" || j.status === "waiting") && <button className="btn danger sm" onClick={() => onControl("cancel")}>Abbrechen</button>}
          <Link className="btn ghost sm" href={`/t/${j.threadId}`} style={{ display: "inline-flex", alignItems: "center" }}>Öffnen</Link>
        </div>
      </div>
      {open && d && (
        <>
          <ul className="cp-list">
            {d.checkpoints.length === 0 && <li><span /><span className="muted">Noch keine Prüfpunkte</span></li>}
            {d.checkpoints.map((c) => <li key={c.id}><span>{c.step}</span><span>{c.summary}</span><em>{money(c.costUsd)} · {tokens(c.tokens)} · {relTime(c.createdAt)}</em></li>)}
          </ul>
          {d.log.length > 0 && (
            <div style={{ padding: "0 16px 14px" }}>
              <div className="table-wrap">
                <table className="log-table">
                  <thead><tr><th>Zeit</th><th>Werkzeug</th><th>Status</th><th>Dauer</th><th>Ergebnis</th></tr></thead>
                  <tbody>
                    {d.log.slice(0, 30).map((l) => (
                      <tr key={l.id}>
                        <td>{new Date(l.createdAt).toLocaleTimeString("de-DE")}</td>
                        <td className="mono">{l.tool}</td>
                        <td>{l.status === "ok" ? "ok" : <span style={{ color: "#B3261E" }}>Fehler</span>}</td>
                        <td>{l.durationMs !== null ? `${(l.durationMs / 1000).toFixed(1)} s` : ""}</td>
                        <td className="mono">{(l.output ?? "").slice(0, 160)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function MonitorPage() {
  const { onUserEvent, toast, me, reloadMe } = useApp();
  const { confirm, node: confirmNode } = useConfirm();
  const kill = me?.killSwitch ?? null;
  const [m, setM] = useState<Monitor | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => get<Monitor>("/monitor").then(setM), []);
  useEffect(() => {
    void load();
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = onUserEvent((e) => {
      if (e.type !== "job.updated" && e.type !== "killswitch") return;
      if (t) clearTimeout(t);
      t = setTimeout(() => void load(), 300);
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, [load, onUserEvent]);

  const control = async (j: MonitorJob, action: "pause" | "resume" | "cancel") => {
    try {
      await post(`/threads/${j.threadId}/job`, { action });
      toast(action === "pause" ? "Pausiert am nächsten Prüfpunkt" : action === "resume" ? "Fortgesetzt" : "Abgebrochen");
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const stopAll = () =>
    confirm("Alles stoppen", "Bricht alle deine Jobs sofort ab, stoppt deine Boxen und sperrt neue Werkzeugaufrufe, bis du den Kill Switch wieder aufhebst.", "Alles stoppen", () =>
      void post<{ jobs: number; boxes: number }>("/kill-switch", { reason: "Im Monitor ausgelöst" }).then(
        (r) => {
          toast(`Gestoppt: ${r.jobs} Jobs, ${r.boxes} Boxen`);
          void reloadMe();
          void load();
        },
        (err: unknown) => toast(err instanceof Error ? err.message : String(err)),
      ),
    );

  const release = async () => {
    const state = await get<{ ownId: string | null }>("/kill-switch");
    if (!state.ownId) return toast("Diesen Kill Switch kann nur der Admin aufheben");
    try {
      await del(`/kill-switch/${state.ownId}`);
      toast("Kill Switch aufgehoben");
      void reloadMe();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <PageShell title="Monitor">
      <PageHead
        title="Monitor"
        sub="Laufende Jobs mit Prüfpunkten, Kosten und Protokoll. Bei Fehlerschleifen oder Kostenspitzen pausieren Jobs automatisch und melden sich."
        actions={
          kill?.active ? (
            kill.scope === "user" ? <button className="btn solid sm" onClick={() => void release()}>Kill Switch aufheben</button> : null
          ) : (
            <button className="btn ghost sm kill-btn" onClick={stopAll}><Icon name="stop" />Alles stoppen</button>
          )
        }
      />
      {confirmNode}
      {kill?.active && (
        <div className="banner kill"><Icon name="stop" />Kill Switch aktiv{kill.scope === "global" ? " für alle Nutzer, nur der Admin kann ihn aufheben" : ""}{kill.reason ? `: ${kill.reason}` : ""}</div>
      )}
      {m && (
        <>
          <div className="pg-stats">
            <div className="stat"><span>Laufen</span><b>{m.active.filter((j) => j.status === "running" || j.status === "queued").length}</b><i>gerade aktiv</i></div>
            <div className="stat"><span>Pausiert</span><b>{m.active.filter((j) => j.status === "paused" || j.status === "waiting").length}</b><i>warten auf dich</i></div>
            <div className="stat"><span>Kosten aktiv</span><b>{money(m.active.reduce((a, j) => a + j.costUsd, 0))}</b><i>laufende Jobs</i></div>
            <div className="stat"><span>Runner</span><b>{m.runners.length}</b><i>{m.runners.map((r) => r.name).join(", ") || "keiner verbunden"}</i></div>
          </div>
          <h3 className="pg-h3">Aktiv</h3>
          {m.active.length === 0 ? <Empty>Gerade läuft nichts.</Empty> : (
            <div className="pg-list">{m.active.map((j) => <JobCard key={j.id} j={j} open={open === j.id} onToggle={() => setOpen(open === j.id ? null : j.id)} onControl={(a) => void control(j, a)} />)}</div>
          )}
          <h3 className="pg-h3">Zuletzt</h3>
          {m.recent.length === 0 ? <Empty>Noch keine abgeschlossenen Jobs.</Empty> : (
            <div className="pg-list">{m.recent.map((j) => <JobCard key={j.id} j={j} open={open === j.id} onToggle={() => setOpen(open === j.id ? null : j.id)} onControl={(a) => void control(j, a)} />)}</div>
          )}
          <p className="pg-foot">Stand {dateTime(new Date().toISOString())}. Grenzen für Kostenspitzen und Fehlerschleifen stellt der Admin ein.</p>
        </>
      )}
    </PageShell>
  );
}
