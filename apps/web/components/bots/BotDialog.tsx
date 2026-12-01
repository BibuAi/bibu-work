"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { BotDTO, ThreadDTO } from "@bibu/shared";
import { del, patch, post } from "@/lib/api";
import { BIBU_COLORS, EYE_SHAPES, botVars } from "@/lib/bibu";
import { BOT_ACCESSORIES, BOT_SHAPES } from "@bibu/shared";
import { Bot } from "../auth/Bot";
import { BrandMark } from "../BrandMark";
import { useApp } from "../AppContext";
import { Dialog, useConfirm } from "../ui";

type Draft = { name: string; label: string; color: string; eyes: string; shape: string; accessory: string; instructions: string; private: boolean; screen: boolean; busyMode: "steer" | "queue" };

const blank: Draft = { name: "", label: "", color: "blue", eyes: "square", shape: "ball", accessory: "none", instructions: "", private: false, screen: false, busyMode: "steer" };

/** Create a Bot, or edit one: name, role, face (colour and eyes) and its job. */
export function BotDialog({ open, bot, onClose }: { open: boolean; bot: BotDTO | null; onClose: () => void }) {
  const { reloadProjects, toast, bots } = useApp();
  const router = useRouter();
  const [d, setD] = useState<Draft>(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirm, node: confirmNode } = useConfirm();

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (bot) setD({ name: bot.name, label: bot.label, color: bot.color, eyes: bot.eyes, shape: bot.shape, accessory: bot.accessory, instructions: bot.instructions, private: bot.private, screen: bot.screen, busyMode: bot.busyMode ?? "steer" });
    else {
      // A colour no other Bot has yet, if there is one.
      const used = new Set(bots.map((b) => b.color));
      setD({ ...blank, color: BIBU_COLORS.find((c) => c.id !== "ink" && !used.has(c.id))?.id ?? "blue" });
    }
  }, [open, bot, bots]);

  const set = (p: Partial<Draft>) => setD((cur) => ({ ...cur, ...p }));

  async function save() {
    if (!d.name.trim()) return setError("Gib dem Bot einen Namen.");
    setBusy(true);
    setError(null);
    try {
      if (bot) {
        await patch(`/bots/${bot.id}`, { name: d.name.trim(), label: d.label.trim(), color: d.color, eyes: d.eyes, shape: d.shape, accessory: d.accessory, instructions: d.instructions, screen: d.screen, busyMode: d.busyMode });
        await reloadProjects();
        onClose();
      } else {
        const created = await post<BotDTO>("/bots", { name: d.name.trim(), label: d.label.trim(), color: d.color, eyes: d.eyes, shape: d.shape, accessory: d.accessory, instructions: d.instructions, private: d.private, screen: d.screen, busyMode: d.busyMode });
        await reloadProjects();
        const dm = await post<ThreadDTO>(`/bots/${created.id}/dm`, {});
        onClose();
        router.push(`/t/${dm.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const remove = () =>
    bot &&
    confirm(
      "Bot löschen",
      `„${bot.name}“ wird gelöscht, mit seinem privaten Chat, seinem Memory und den Dateien in seinem Ordner. Andere Chats mit ihm gehen an einen anderen Bot.`,
      "Löschen",
      () =>
        void del(`/bots/${bot.id}`)
          .then(async () => {
            await reloadProjects();
            toast("Bot gelöscht");
            onClose();
            router.push("/");
          })
          .catch((err: unknown) => toast(err instanceof Error ? err.message : "Löschen fehlgeschlagen")),
    );


  return (
    <>
      <Dialog
        open={open}
        title={bot ? "Bot bearbeiten" : "Neuer Bot"}
        onClose={onClose}
        width={560}
        footer={
          <>
            {bot && (
              <button className="btn ghost danger push-left" type="button" onClick={remove}>
                Löschen
              </button>
            )}
            <button className="btn ghost" type="button" onClick={onClose}>
              Abbrechen
            </button>
            <button className="btn solid" type="button" disabled={busy} onClick={() => void save()}>
              {bot ? "Speichern" : "Bot anlegen"}
            </button>
          </>
        }>
        <form
          className="dlg-body bot-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}>
          <div className="bot-form-top">
            <div className="bot-preview" style={botVars({ color: d.color })}>
              <Bot size={92} eyes={d.eyes} shape={d.shape} accessory={d.accessory} mood={busy ? "busy" : "idle"} />
            </div>
            <div className="bot-form-id">
              <label className="fld-l">
                <span>Name</span>
                <input className="fld" value={d.name} autoFocus placeholder="Zum Beispiel Recherche" maxLength={120} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <label className="fld-l">
                <span>Rolle</span>
                <input className="fld" value={d.label} placeholder="Zum Beispiel Sucht und prüft Infos" maxLength={60} onChange={(e) => set({ label: e.target.value })} />
              </label>
            </div>
          </div>
          <div className="fld-l">
            <span>Farbe</span>
            <div className="swatches" role="radiogroup" aria-label="Farbe">
              {BIBU_COLORS.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={d.color === c.id} aria-label={c.name} title={c.name} className={`swatch${d.color === c.id ? " on" : ""}`} onClick={() => set({ color: c.id })}>
                  <BrandMark size={30} ball={c.ball} eye={c.eye} eyes={d.eyes} shape={d.shape} />
                </button>
              ))}
            </div>
          </div>
          <div className="fld-l">
            <span>Augen</span>
            <div className="eye-picks" role="radiogroup" aria-label="Augen">
              {EYE_SHAPES.map((e) => (
                <button key={e.id} type="button" role="radio" aria-checked={d.eyes === e.id} className={`eye-pick${d.eyes === e.id ? " on" : ""}`} onClick={() => set({ eyes: e.id })} style={botVars({ color: d.color })}>
                  <BrandMark size={26} eyes={e.id} shape={d.shape} />
                  <span>{e.name}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="fld-l">
            <span>Form</span>
            <div className="eye-picks" role="radiogroup" aria-label="Form">
              {BOT_SHAPES.map((sh) => (
                <button key={sh.id} type="button" role="radio" aria-checked={d.shape === sh.id} className={`eye-pick${d.shape === sh.id ? " on" : ""}`} onClick={() => set({ shape: sh.id })} style={botVars({ color: d.color })}>
                  <BrandMark size={26} eyes={d.eyes} shape={sh.id} />
                  <span>{sh.name}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="fld-l">
            <span>Zubehör</span>
            <div className="eye-picks" role="radiogroup" aria-label="Zubehör">
              {BOT_ACCESSORIES.map((ac) => (
                <button key={ac.id} type="button" role="radio" aria-checked={d.accessory === ac.id} className={`eye-pick${d.accessory === ac.id ? " on" : ""}`} onClick={() => set({ accessory: ac.id })} style={botVars({ color: d.color })}>
                  <BrandMark size={26} eyes={d.eyes} shape={d.shape} accessory={ac.id} />
                  <span>{ac.name}</span>
                </button>
              ))}
            </div>
          </div>
          <label className="fld-l">
            <span>Aufgabe und Regeln</span>
            <textarea
              className="fld area"
              value={d.instructions}
              placeholder="Was macht der Bot, welche Quellen nutzt er, was darf er nicht ohne Rückfrage? Das bekommt er in jedem Chat."
              onChange={(e) => set({ instructions: e.target.value })}
            />
          </label>
          <label className="fld-l">
            <span>Wenn du schreibst, während der Bot arbeitet</span>
            <select className="fld" value={d.busyMode} onChange={(e) => set({ busyMode: e.target.value as Draft["busyMode"] })}>
              <option value="steer">Liest es beim nächsten Schritt und passt die Arbeit an</option>
              <option value="queue">Arbeitet erst fertig, dann kommt die Nachricht dran</option>
            </select>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={d.screen} onChange={(e) => set({ screen: e.target.checked })} />
            <span>
              Bildschirm in der VM
              <span className="muted small"> · der Bot kann einen Desktop mit Maus und Tastatur bedienen; jede Sitzung braucht deine Freigabe</span>
            </span>
          </label>
          {!bot && (
            <label className="check-row">
              <input type="checkbox" checked={d.private} onChange={(e) => set({ private: e.target.checked })} />
              <span>
                Privat: arbeitet nur auf privat Runnern ohne Internet
                <span className="muted small"> · lässt sich später nicht ändern</span>
              </span>
            </label>
          )}
          {error && <div className="errline">{error}</div>}
          <button type="submit" hidden />
        </form>
      </Dialog>
      {confirmNode}
    </>
  );
}
