"use client";

import { useEffect, useState } from "react";
import type { SkillDTO, SkillDetail, SkillSearchHit } from "@bibu/shared";
import { ApiError, del, get, patch, post } from "@/lib/api";
import { Icon } from "../Icon";
import { Dialog, Empty, Menu, Row, Switch, useConfirm } from "../ui";
import { FormDialog } from "../FormDialog";
import { useApp } from "../AppContext";
import { InstallButton, installs, MarketCard, MarketGrid, SearchBox, SubTabs, useSearch, type InstallState } from "./Market";

type Full = SkillDTO & { instructions: string };

const sourceLabel: Record<SkillDTO["source"], string> = { "skills.sh": "skills.sh", github: "GitHub", custom: "Eigener" };

function sourceUrl(s: SkillDTO): string | null {
  if (!s.sourceRef) return null;
  if (s.source === "skills.sh") return `https://skills.sh/${s.sourceRef}`;
  return /^https?:\/\//.test(s.sourceRef) ? s.sourceRef : `https://github.com/${s.sourceRef}`;
}

const WARNING = "Ein Skill gibt dem Agenten Anweisungen und kann Skripte mitbringen, die im Mode Voll in der Box laufen. Installiere nur Skills aus Quellen, denen du vertraust.";

export function SkillsPanel({ initialView }: { initialView: "discover" | "installed" }) {
  const { toast } = useApp();
  const { confirm, node } = useConfirm();
  const [view, setView] = useState(initialView);
  const [q, setQ] = useState("");
  const [installed, setInstalled] = useState<SkillDTO[] | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [detail, setDetail] = useState<{ hit: SkillSearchHit; data: SkillDetail | null; error: string | null } | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [editing, setEditing] = useState<Full | null>(null);
  const search = useSearch((query) => get<SkillSearchHit[]>(`/skills/browse?q=${encodeURIComponent(query)}`), q);

  const load = () => get<SkillDTO[]>("/skills").then(setInstalled);
  useEffect(() => {
    void load();
  }, []);

  const installedRefs = new Set((installed ?? []).map((s) => s.sourceRef).filter((r): r is string => Boolean(r)));
  const stateOf = (hit: SkillSearchHit): InstallState => (installedRefs.has(hit.id) ? "done" : busy[hit.id] ? "busy" : hit.installable ? "idle" : "blocked");

  async function install(hit: SkillSearchHit, confirmed = false): Promise<void> {
    setBusy((b) => ({ ...b, [hit.id]: true }));
    try {
      const s = await post<SkillDTO>("/skills/install", { id: hit.id, confirm: confirmed });
      toast(`Skill „${s.name}“ installiert`);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 428) {
        confirm(`Skill „${hit.name}“ installieren`, `${WARNING} Quelle: ${hit.source}`, "Installieren", () => void install(hit, true));
        return;
      }
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy((b) => ({ ...b, [hit.id]: false }));
    }
  }

  async function openDetail(hit: SkillSearchHit) {
    setDetail({ hit, data: null, error: null });
    try {
      const data = await get<SkillDetail>(`/skills/browse/detail?id=${encodeURIComponent(hit.id)}`);
      setDetail((d) => (d?.hit.id === hit.id ? { hit, data, error: null } : d));
    } catch (err) {
      setDetail((d) => (d?.hit.id === hit.id ? { hit, data: null, error: err instanceof Error ? err.message : String(err) } : d));
    }
  }

  async function openEdit(s: SkillDTO) {
    setEditing(await get<Full>(`/skills/${s.id}`));
  }

  const hits = search.data ?? [];

  return (
    <>
      <div className="mk-bar">
        <SubTabs value={view} options={[["discover", "Entdecken", null], ["installed", "Installiert", installed?.length ?? null]]} onChange={setView} />
        <span className="ed-sp" />
        <button className="btn ghost sm" onClick={() => setGithubOpen(true)}><Icon name="link" />Von GitHub</button>
        <button className="btn ghost sm" onClick={() => setCustomOpen(true)}><Icon name="plus" />Eigener Skill</button>
      </div>

      {view === "discover" ? (
        <div className="mk-pane">
          <SearchBox value={q} onChange={setQ} placeholder="Skills auf skills.sh suchen, zum Beispiel pdf, excel, design" busy={search.loading && hits.length > 0} />
          <p className="mk-hint">{q.trim().length >= 2 ? "Ergebnisse von skills.sh" : "Beliebt auf skills.sh"} · Skills liefern dem Agenten Anleitungen und Vorlagen für bestimmte Aufgaben.</p>
          <MarketGrid loading={search.loading} empty={hits.length === 0} error={search.error}>
            {hits.map((h) => (
              <MarketCard
                key={h.id}
                icon="sparkles"
                tone="accent"
                title={h.name}
                sub={h.source}
                meta={<><Icon name="download" />{installs(h.installs)}</>}
                onOpen={() => void openDetail(h)}
                action={<InstallButton state={stateOf(h)} label="Installieren" doneLabel="Installiert" blockedLabel="Keine GitHub Quelle" onClick={() => void install(h)} />}
              />
            ))}
          </MarketGrid>
        </div>
      ) : installed === null ? null : installed.length === 0 ? (
        <Empty>Noch keine Skills. Entdecke welche auf skills.sh oder lege einen eigenen an.</Empty>
      ) : (
        <div className="pg-list mk-pane">
          {installed.map((s) => {
            const url = sourceUrl(s);
            return (
              <Row
                key={s.id}
                main={<><Icon name="sparkles" className="mk-row-ic" />{s.name}<span className="tag soft">{sourceLabel[s.source]}</span>{s.files.length > 0 && <span className="tag soft">{s.files.length} Dateien</span>}</>}
                sub={s.description}
                right={
                  <>
                    <Switch on={s.enabled} label="Aktiv" onChange={async (v) => { await patch(`/skills/${s.id}`, { enabled: v }); await load(); }} />
                    <Menu
                      align="right"
                      items={[
                        s.source === "custom"
                          ? { label: "Bearbeiten", icon: "edit", onClick: () => void openEdit(s) }
                          : { label: "Aus Quelle aktualisieren", icon: "retry", onClick: () => void post<SkillDTO>(`/skills/${s.id}/refresh`).then(() => { toast("Aktualisiert"); return load(); }, (err: unknown) => toast(err instanceof Error ? err.message : String(err))) },
                        ...(url ? [{ label: "Quelle öffnen", icon: "external" as const, onClick: () => window.open(url, "_blank", "noopener") }] : []),
                        { sep: true as const },
                        { label: "Entfernen", icon: "trash", danger: true, onClick: () => confirm("Skill entfernen", `„${s.name}“ wird gelöscht.`, "Entfernen", () => void del(`/skills/${s.id}`).then(load)) },
                      ]}
                      trigger={({ onClick }) => <button className="icon-btn sm" onClick={onClick} aria-label="Mehr"><Icon name="more" /></button>}
                    />
                  </>
                }
              />
            );
          })}
        </div>
      )}

      <Dialog
        open={detail !== null}
        title={detail?.hit.name ?? ""}
        onClose={() => setDetail(null)}
        width={680}
        footer={
          detail && (
            <>
              {detail.data && <a className="btn ghost" href={detail.data.url} target="_blank" rel="noopener noreferrer"><Icon name="external" />Auf GitHub</a>}
              <span className="ed-sp" />
              <InstallButton state={stateOf(detail.hit)} label="Installieren" doneLabel="Installiert" blockedLabel="Keine GitHub Quelle" onClick={() => void install(detail.hit)} />
            </>
          )
        }
      >
        <div className="dlg-body">
          {detail?.error ? (
            <p className="errline">{detail.error}</p>
          ) : !detail?.data ? (
            <div className="mk-loading"><span className="spin" />Lade Skill von GitHub …</div>
          ) : (
            <>
              <p className="dlg-sub">{detail.data.description}</p>
              <div className="mk-facts">
                <span><Icon name="folder" />{detail.data.source}</span>
                <span><Icon name="download" />{installs(detail.hit.installs)}</span>
                <span><Icon name="file" />{detail.data.files.length + 1} Dateien</span>
              </div>
              <pre className="preview-text mk-preview">{detail.data.preview}</pre>
              <p className="pg-foot">{WARNING}</p>
            </>
          )}
        </div>
      </Dialog>

      <FormDialog
        open={githubOpen}
        title="Skill von GitHub installieren"
        okLabel="Installieren"
        width={560}
        fields={[{ key: "ref", label: "Repository oder Link", placeholder: "owner/repo/skill oder https://github.com/owner/repo/tree/main/skills/name", required: true, hint: WARNING }]}
        onClose={() => setGithubOpen(false)}
        onSubmit={async (v) => {
          const s = await post<SkillDTO>("/skills/github", { ref: v.ref, confirm: true });
          toast(`Skill „${s.name}“ installiert`);
          setView("installed");
          await load();
        }}
      />

      <FormDialog
        open={customOpen}
        title="Eigener Skill"
        okLabel="Anlegen"
        width={640}
        fields={[
          { key: "name", label: "Name", placeholder: "rechnungen-pruefen", required: true, hint: "Kleinbuchstaben, Ziffern und Bindestriche" },
          { key: "description", label: "Wann soll der Agent ihn nutzen?", placeholder: "Prüft Rechnungen auf Summen, Steuer und Fälligkeit", required: true },
          { key: "instructions", label: "Anweisungen (Markdown)", type: "textarea", placeholder: "# Rechnungen prüfen\n\n1. Lies jede Rechnung …", required: true },
        ]}
        onClose={() => setCustomOpen(false)}
        onSubmit={async (v) => {
          const s = await post<SkillDTO>("/skills/custom", { name: v.name, description: v.description, instructions: v.instructions });
          toast(`Skill „${s.name}“ angelegt`);
          setView("installed");
          await load();
        }}
      />

      <FormDialog
        open={editing !== null}
        title={editing ? `Skill „${editing.name}“ bearbeiten` : ""}
        okLabel="Speichern"
        width={640}
        fields={
          editing
            ? [
                { key: "description", label: "Wann soll der Agent ihn nutzen?", value: editing.description, required: true },
                { key: "instructions", label: "Anweisungen (Markdown)", type: "textarea", value: editing.instructions, required: true },
              ]
            : []
        }
        onClose={() => setEditing(null)}
        onSubmit={async (v) => {
          if (!editing) return;
          await patch(`/skills/${editing.id}`, { description: v.description, instructions: v.instructions });
          toast("Gespeichert");
          await load();
        }}
      />
      {node}
    </>
  );
}
