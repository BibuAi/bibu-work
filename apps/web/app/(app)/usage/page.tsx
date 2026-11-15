"use client";

import { useEffect, useMemo, useState } from "react";
import { get } from "@/lib/api";
import { money, tokens } from "@/lib/format";
import { PageShell } from "@/components/PageShell";
import { PageHead, Seg } from "@/components/ui";
import { useApp } from "@/components/AppContext";

type Usage = {
  days: number;
  daily: Array<{ day: string; tokens: number; cost: number }>;
  byModel: Array<{ model: string; provider: string; tokens: number; cost: number }>;
  byProject: Array<{ projectId: string | null; name: string | null; tokens: number; cost: number }>;
  totals: { input: number; output: number; cost: number; chatgptCost: number };
  month: { usedCostUsd: number; usedTokens: number; limitCostUsd: number | null; limitTokens: number | null; exceeded: boolean; reason: string | null };
  jobsDone: number;
};

function Split({ title, items }: { title: string; items: Array<{ name: string; tokens: number }> }) {
  const total = items.reduce((a, b) => a + b.tokens, 0) || 1;
  return (
    <div className="pg-card">
      <div className="pg-card-t">{title}</div>
      {items.length === 0 && <div className="empty-hint">Noch keine Daten</div>}
      {items.map((it) => {
        const pct = Math.round((it.tokens / total) * 100);
        return (
          <div className="split" key={it.name}>
            <span>{it.name}</span>
            <span className="bar-bg"><i style={{ width: `${pct}%` }} /></span>
            <em>{pct} %</em>
          </div>
        );
      })}
    </div>
  );
}

export default function UsagePage() {
  const { me } = useApp();
  const [days, setDays] = useState<"7" | "30">("30");
  const [u, setU] = useState<Usage | null>(null);
  useEffect(() => {
    void get<Usage>(`/usage?days=${days}`).then(setU);
  }, [days, me?.budget.usedCostUsd]);

  const series = useMemo(() => {
    const n = Number(days);
    const map = new Map((u?.daily ?? []).map((d) => [d.day, d.tokens]));
    const out: Array<{ day: string; v: number }> = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000);
      const key = d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
      out.push({ day: key, v: map.get(key) ?? 0 });
    }
    return out;
  }, [u, days]);

  const W = 640;
  const H = 150;
  const max = Math.max(1, ...series.map((s) => s.v));
  const bw = W / series.length;
  const m = u?.month;

  return (
    <PageShell title="Nutzung">
      <PageHead title="Nutzung" sub="Tokens und Kosten deines Kontos. Beim ChatGPT Konto ist der Betrag der geschätzte API Gegenwert." actions={<Seg value={days} options={[["7", "7 Tage"], ["30", "30 Tage"]]} onChange={setDays} />} />
      {u && (
        <>
          <div className="pg-stats">
            <div className="stat"><span>Tokens</span><b>{tokens(u.totals.input + u.totals.output)}</b><i>{tokens(u.totals.input)} rein, {tokens(u.totals.output)} raus</i></div>
            <div className="stat"><span>Aufgaben</span><b>{u.jobsDone}</b><i>erledigt</i></div>
            <div className="stat"><span>Kosten</span><b>{money(u.totals.cost)}</b><i>{u.totals.chatgptCost > 0 ? `davon ${money(u.totals.chatgptCost)} über ChatGPT Abo` : "zu Listenpreisen"}</i></div>
            <div className="stat"><span>Budget im Monat</span><b>{m?.limitCostUsd !== null && m?.limitCostUsd !== undefined ? `${Math.round((m.usedCostUsd / Math.max(m.limitCostUsd, 0.0001)) * 100)} %` : "frei"}</b><i>{m ? `${money(m.usedCostUsd)}${m.limitCostUsd !== null ? ` von ${money(m.limitCostUsd)}` : ""}${m.limitTokens !== null ? `, ${tokens(m.usedTokens)} von ${tokens(m.limitTokens)} Tokens` : ""}` : ""}</i></div>
          </div>
          {m?.reason && <div className="banner"><span>{m.reason}</span></div>}
          <div className="pg-card">
            <div className="pg-card-t">Tokens pro Tag</div>
            <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Tokens pro Tag">
              {series.map((s, i) => {
                const h = Math.max(3, (s.v / max) * (H - 18));
                return (
                  <rect key={s.day} x={i * bw + bw * 0.18} y={H - h} width={bw * 0.64} height={h} rx={3} className={i === series.length - 1 ? "bar now" : "bar"}>
                    <title>{`${s.day}: ${s.v.toLocaleString("de-DE")} Tokens`}</title>
                  </rect>
                );
              })}
            </svg>
          </div>
          <div className="pg-two">
            <Split title="Nach Projekt" items={u.byProject.map((p) => ({ name: p.name ?? "Ohne Projekt", tokens: p.tokens }))} />
            <Split title="Nach Modell" items={u.byModel.map((p) => ({ name: p.model, tokens: p.tokens }))} />
          </div>
          <p className="pg-foot">Kosten werden aus den Listenpreisen der Modelle berechnet. Der Admin kann Preise anpassen und monatliche Limits setzen.</p>
        </>
      )}
    </PageShell>
  );
}
