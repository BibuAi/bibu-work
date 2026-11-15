"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { post } from "@/lib/api";
import type { Workflow } from "@/lib/workflows";
import { useApp } from "./AppContext";
import { Dialog } from "./ui";

export function RunWorkflowDialog({ wf, onClose }: { wf: Workflow | null; onClose: () => void }) {
  const router = useRouter();
  const { toast } = useApp();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (wf) {
      setValues(Object.fromEntries(wf.params.map((p) => [p.key, p.defaultValue])));
      setError(null);
    }
  }, [wf]);
  async function run() {
    if (!wf) return;
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ threadId: string }>(`/workflows/${wf.id}/run`, { params: values });
      toast(`„${wf.name}“ gestartet`);
      onClose();
      router.push(`/t/${r.threadId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={Boolean(wf)}
      title={wf ? `${wf.name} starten` : ""}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Abbrechen</button>
          <button className="btn solid" disabled={busy} onClick={() => void run()}>Starten</button>
        </>
      }
    >
      <div className="dlg-body">
        {wf?.params.length ? (
          wf.params.map((p) => (
            <label className="fld-l" key={p.key}>
              <span>{p.label}{p.required ? " *" : ""}</span>
              <input className="fld" value={values[p.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.value }))} />
            </label>
          ))
        ) : (
          <p className="dlg-sub">{wf?.steps.length} Schritte werden nacheinander in einem neuen Thread ausgeführt.</p>
        )}
        {error && <div className="errline">{error}</div>}
      </div>
    </Dialog>
  );
}
