"use client";

import { useEffect, useState } from "react";
import { ApiError, post } from "@/lib/api";
import type { ApprovalDTO } from "@/lib/types";
import { Icon } from "../Icon";

function remaining(iso: string, now: number): string {
  const s = Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  if (s >= 60) return `${Math.floor(s / 60)} min`;
  return `${s} s`;
}

export function ApprovalCard({ approval, onDone, onError }: { approval: ApprovalDTO; onDone: (a: ApprovalDTO) => void; onError: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [showInput, setShowInput] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  async function decide(decision: "approve" | "deny" | "always") {
    setBusy(true);
    try {
      onDone(await post<ApprovalDTO>(`/approvals/${approval.id}`, { decision }));
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Entscheidung fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  const expired = new Date(approval.expiresAt).getTime() <= now;

  return (
    <div className="approval" role="alertdialog" aria-labelledby={`ap-${approval.id}`}>
      <div className="approval-head">
        <span className="approval-ic"><Icon name="shield" /></span>
        <span className="approval-text">
          <span className="approval-t" id={`ap-${approval.id}`}>Freigabe nötig: {approval.title}</span>
          <span className="approval-s mono">{approval.tool}</span>
        </span>
        <span className="approval-time">{expired ? "Abgelaufen" : `noch ${remaining(approval.expiresAt, now)}`}</span>
      </div>
      <div className="approval-desc">{approval.description}</div>
      <button className="approval-toggle" onClick={() => setShowInput(!showInput)} aria-expanded={showInput}>
        <Icon name="chev" className={showInput ? "open" : undefined} />
        Genauer Aufruf
      </button>
      {showInput && <pre className="approval-input">{JSON.stringify(approval.input, null, 2)}</pre>}
      <div className="approval-actions">
        <button className="btn solid sm" disabled={busy || expired} onClick={() => void decide("approve")}>Ja</button>
        <button className="btn ghost sm" disabled={busy || expired} onClick={() => void decide("deny")}>Nein</button>
        <button className="btn ghost sm" disabled={busy || expired} onClick={() => void decide("always")}>Immer erlauben in diesem Thread</button>
      </div>
    </div>
  );
}
