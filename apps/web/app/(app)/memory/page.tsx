"use client";

import { useEffect, useMemo, useState } from "react";
import { del, get, patch, post } from "@/lib/api";
import { PageShell } from "@/components/PageShell";
import { Icon } from "@/components/Icon";
import { Empty, PageHead, Row, Switch, useConfirm } from "@/components/ui";
import { FormDialog, type FormField } from "@/components/FormDialog";
import { useApp } from "@/components/AppContext";

type Memory = { id: string; text: string; projectId: string | null; source: "user" | "agent"; createdAt: string };

export default function MemoryPage() {
  const { me, projects, reloadMe, toast } = useApp();
  const [list, setList] = useState<Memory[] | null>(null);
  const [edit, setEdit] = useState<Memory | "new" | null>(null);
  const { confirm, node } = useConfirm();
  const load = () => get<Memory[]>("/memories").then(setList);
  useEffect(() => {
    void load();
  }, []);
  const on = me?.settings.memoryEnabled ?? true;
  const fields = useMemo<FormField[]>(
    () => [
      { key: "text", label: "Was sollen sich deine Bots merken?", type: "textarea", value: edit && edit !== "new" ? edit.text : "", required: true },
      { key: "projectId", label: "Gilt für", type: "select", value: edit && edit !== "new" ? (edit.projectId ?? "") : "", options: [["", "Alle Bots"], ...projects.map((p) => [p.id, `Nur ${p.name}`] as [string, string])] },
    ],
    [edit, projects],
  );
  return (
    <PageShell title="Memory">
      <PageHead title="Memory" sub="Das merken sich deine Bots über dich. Globale Einträge gelten für alle Bots, andere nur für einen." actions={<button className="btn solid" onClick={() => setEdit("new")}>Hinzufügen</button>} />
      <div className="pg-list">
        <Row main="Memory nutzen" sub="BibuWork berücksichtigt gespeicherte Einträge und darf selbst neue anlegen." right={<Switch on={on} label="Memory nutzen" onChange={async (v) => { await patch("/settings", { memoryEnabled: v }); await reloadMe(); }} />} />
      </div>
      {list === null ? null : list.length === 0 ? (
        <Empty>Noch nichts gespeichert.</Empty>
      ) : (
        <>
          <div className={`pg-list${on ? "" : " dim"}`}>
            {list.map((m) => (
              <Row
                key={m.id}
                main={m.text}
                sub={<><span className="tag soft">{m.projectId ? (projects.find((p) => p.id === m.projectId)?.name ?? "Bot") : "Alle Bots"}</span>{m.source === "agent" && <> <span className="tag soft">Von Bibu erstellt</span></>}</>}
                right={
                  <>
                    <button className="icon-btn sm" aria-label="Bearbeiten" title="Bearbeiten" onClick={() => setEdit(m)}><Icon name="edit" /></button>
                    <button className="icon-btn sm" aria-label="Löschen" title="Löschen" onClick={() => void del(`/memories/${m.id}`).then(load)}><Icon name="trash" /></button>
                  </>
                }
              />
            ))}
          </div>
          <div><button className="btn danger sm" onClick={() => confirm("Memory löschen", "Alles, was sich BibuWork gemerkt hat, wird gelöscht.", "Alles löschen", () => void del("/memories").then(load).then(() => toast("Memory gelöscht")))}>Alles löschen</button></div>
        </>
      )}
      <FormDialog
        open={edit !== null}
        title={edit === "new" ? "Eintrag hinzufügen" : "Eintrag bearbeiten"}
        fields={fields}
        okLabel="Speichern"
        onClose={() => setEdit(null)}
        onSubmit={async (v) => {
          const body = { text: v.text, projectId: v.projectId || null };
          if (edit && edit !== "new") await patch(`/memories/${edit.id}`, body);
          else await post("/memories", body);
          await load();
        }}
      />
      {node}
    </PageShell>
  );
}
