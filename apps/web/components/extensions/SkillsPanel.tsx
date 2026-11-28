"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { SkillDTO, SkillDetail, SkillSearchHit } from "@bibu/shared";
import { ApiError, del, get, patch, post } from "@/lib/api";
import { renderMarkdown } from "@/lib/markdown";
import { Icon } from "../Icon";
import { Dialog, Empty, Menu, Row, Switch, useConfirm } from "../ui";
import { FormDialog } from "../FormDialog";
import { useApp } from "../AppContext";
import { InstallButton, installs, Logo, MarketCard, MarketGrid, SearchBox, SubTabs, useSearch, type InstallState } from "./Market";

type Full = SkillDTO & { instructions: string };

const sourceLabel: Record<SkillDTO["source"], string> = { "skills.sh": "skills.sh", github: "GitHub", custom: "Eigener" };

function sourceUrl(s: SkillDTO): string | null {
  if (!s.sourceRef) return null;
  if (s.source === "skills.sh") return `https://skills.sh/${s.sourceRef}`;
  return /^https?:\/\//.test(s.sourceRef) ? s.sourceRef : `https://github.com/${s.sourceRef}`;
}

function stripFrontmatter(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
}

function SkillDoc({ text }: { text: string }) {
  const html = useMemo(() => renderMarkdown(stripFrontmatter(text)), [text]);
  return <div className="md mk-doc" dangerouslySetInnerHTML={{ __html: html }} />;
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
  const [descs, setDescs] = useState<Record<string, string | null>>({});
  const asked = useRef(new Set<string>());

  useEffect(() => {
    const missing = (search.data ?? []).filter((h) => h.description === null && !asked.current.has(h.id)).map((h) => h.id);
    if (!missing.length) return;
    for (const id of missing) asked.current.add(id);
    post<Record<string, string | null>>("/skills/browse/descriptions", { ids: missing }).then(
      (r) => setDescs((d) => ({ ...d, ...Object.fromEntries(missing.map((id) => [id, r[id] ?? null])) })),
      () => setDescs((d) => ({ ...d, ...Object.fromEntries(missing.map((id) => [id, null])) })),
    );
  }, [search.data]);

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
            {hits.map((h) => {
              const body = h.description ?? descs[h.id];
              return (
                <MarketCard
                  key={h.id}
                  logo={<Logo src={h.logo} name={h.source} />}
                  title={h.name}
                  sub={h.source}
                  body={body}
                  bodyLoading={body === undefined}
                  meta={<><Icon name="download" />{installs(h.installs, true)}</>}
                  onOpen={() => void openDetail(h)}
                  action={<InstallButton state={stateOf(h)} label="Installieren" doneLabel="Installiert" blockedLabel="Keine GitHub Quelle" onClick={() => void install(h)} />}
                />
              );
            })}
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
                main={<><Logo src={s.logo} name={s.sourceRef ?? s.name} size={22} />{s.name}<span className="tag soft">{sourceLabel[s.source]}</span>{s.files.length > 0 && <span className="tag soft">{s.files.length} Dateien</span>}</>}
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
        title={
          detail && (
            <span className="mk-dlg-title">
              <Logo src={detail.data?.logo ?? detail.hit.logo} name={detail.hit.source} size={32} />
              <span className="mk-titles">
                <span className="mk-title">{detail.hit.name}</span>
                <span className="mk-sub">{detail.hit.source}</span>
              </span>
            </span>
          )
        }
        onClose={() => setDetail(null)}
        width={720}
        tall
        footer={
          detail && (
            <>
              {detail.data && <a className="btn ghost" href={detail.data.url} target="_blank" rel="noopener noreferrer"><Icon name="external" />Auf GitHub</a>}
              <span className="ed-sp" />
              <InstallButton primary state={stateOf(detail.hit)} label="Installieren" doneLabel="Installiert" blockedLabel="Keine GitHub Quelle" onClick={() => void install(detail.hit)} />
            </>
          )
        }
      >
        <div className="dlg-body mk-detail">
          {detail?.error ? (
            <p className="errline">{detail.error}</p>
          ) : !detail?.data ? (
            <div className="mk-loading"><span className="spin" />Lade Skill von GitHub …</div>
          ) : (
            <>
              {detail.data.description && <p className="mk-lead">{detail.data.description}</p>}
              <div className="mk-facts">
                <span><Icon name="download" />{installs(detail.hit.installs)}</span>
                <span><Icon name="file" />{detail.data.files.length + 1} {detail.data.files.length === 0 ? "Datei" : "Dateien"}</span>
              </div>
              <SkillDoc text={detail.data.preview} />
              {detail.data.files.length > 0 && (
                <div className="mk-files">
                  <div className="mk-files-t">Mitgelieferte Dateien</div>
                  <ul>{detail.data.files.slice(0, 40).map((f) => <li key={f} className="mono">{f}</li>)}</ul>
                </div>
              )}
              <p className="mk-warn"><Icon name="shield" />{WARNING}</p>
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
