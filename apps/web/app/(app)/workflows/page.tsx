"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { del, get, post } from "@/lib/api";
import { relTime } from "@/lib/format";
import type { Workflow } from "@/lib/workflows";
import { PageShell } from "@/components/PageShell";
import { Icon } from "@/components/Icon";
import { Empty, Menu, PageHead, Row, useConfirm } from "@/components/ui";
import { RunWorkflowDialog } from "@/components/RunWorkflowDialog";
import { useApp } from "@/components/AppContext";

export default function WorkflowsPage() {
  const router = useRouter();
  const { toast } = useApp();
  const [list, setList] = useState<Workflow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [run, setRun] = useState<Workflow | null>(null);
  const { confirm, node } = useConfirm();
  const load = () => get<Workflow[]>("/workflows").then(setList);
  useEffect(() => {
    void load();
  }, []);

  return (
    <PageShell title="Workflows">
      <PageHead title="Workflows" sub="Feste Abläufe, die BibuWork immer gleich ausführt. Manuell oder per Zeitplan, Webhook und Beobachter startbar." actions={<Link className="btn solid" href="/workflows/new" style={{ display: "inline-flex", alignItems: "center" }}>Neuer Workflow</Link>} />
      {list === null ? null : list.length === 0 ? (
        <Empty>Noch keine Workflows. Lege Schritte mit Anweisungen und Parametern an und starte sie mit einem Klick.</Empty>
      ) : (
        <div className="pg-list">
          {list.map((w) => (
            <div className={`pg-item${open === w.id ? " open" : ""}`} key={w.id}>
              <Row
                main={
                  <button className="pg-name" aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? null : w.id)}>
                    <Icon name="chev" className="pg-chev" />
                    {w.name}
                  </button>
                }
                sub={`${w.description ? `${w.description} ` : ""}${w.steps.length} Schritte${w.params.length ? `, ${w.params.length} Parameter` : ""}. ${w.lastRunAt ? `Zuletzt ${relTime(w.lastRunAt)}, ${w.runCount} Läufe.` : "Noch nie gelaufen."}`}
                right={
                  <>
                    <Link className="btn ghost sm" href={`/workflows/${w.id}`} style={{ display: "inline-flex", alignItems: "center" }}>Bearbeiten</Link>
                    <button className="btn solid sm" onClick={() => setRun(w)}>Starten</button>
                    <Menu
                      align="right"
                      items={[
                        {
                          label: "Duplizieren",
                          icon: "copy",
                          onClick: async () => {
                            const c = await post<Workflow>("/workflows", { name: `${w.name} Kopie`, description: w.description, projectId: w.projectId, permissionMode: w.permissionMode, params: w.params, steps: w.steps });
                            await load();
                            router.push(`/workflows/${c.id}`);
                          },
                        },
                        { sep: true },
                        { label: "Löschen", icon: "trash", danger: true, onClick: () => confirm("Workflow löschen", `„${w.name}“ wird gelöscht. Laufende Threads bleiben erhalten.`, "Löschen", () => void del(`/workflows/${w.id}`).then(load).then(() => toast("Gelöscht"))) },
                      ]}
                      trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>}
                    />
                  </>
                }
              />
              {open === w.id && (
                <ol className="pg-steps">
                  {w.steps.map((s) => <li key={s.id}>{s.title}</li>)}
                </ol>
              )}
            </div>
          ))}
        </div>
      )}
      <RunWorkflowDialog wf={run} onClose={() => setRun(null)} />
      {node}
    </PageShell>
  );
}
