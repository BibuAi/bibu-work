"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { del, patch, post } from "@/lib/api";
import type { ThreadDTO } from "@/lib/types";
import { useApp } from "./AppContext";
import { FormDialog, type FormField } from "./FormDialog";
import { useConfirm, type MenuItem } from "./ui";

export const DEFAULT_NOTE = "Mach dort weiter, wo du aufgehört hast.";

type Form = { title: string; fields: FormField[]; ok: string; submit: (v: Record<string, string>) => Promise<void> };

function sleepTarget(choice: string): Date {
  const d = new Date();
  if (choice === "1h") return new Date(Date.now() + 3600_000);
  if (choice === "4h") return new Date(Date.now() + 4 * 3600_000);
  if (choice === "abend") {
    d.setHours(18, 0, 0, 0);
    if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
    return d;
  }
  if (choice === "woche") {
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
    d.setHours(8, 0, 0, 0);
    return d;
  }
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return d;
}

/** The actions for a thread (rename, pin, sleep, move, delete), shared by the sidebar's row menu,
 *  its right click menu and the title menu above a chat. Render `node` once. */
export function useThreadMenu(opts: { onBots?: (t: ThreadDTO) => void; onEditBot?: (botId: string) => void } = {}) {
  const { bots, wakeups, reloadWakeups, toast } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const [form, setForm] = useState<Form | null>(null);
  const { confirm, node: confirmNode } = useConfirm();

  const rename = (t: ThreadDTO) =>
    t.kind === "chat"
      ? setForm({
          title: "Thema bearbeiten",
          ok: "Speichern",
          fields: [
            { key: "title", label: "Thema", value: t.title, required: true },
            { key: "topic", label: "Worum geht es?", type: "textarea", value: t.topic },
          ],
          submit: async (v) => void (await patch(`/threads/${t.id}`, { title: v.title, topic: v.topic ?? "" })),
        })
      : setForm({ title: "Chat umbenennen", ok: "Speichern", fields: [{ key: "title", label: "Titel", value: t.title, required: true }], submit: async (v) => void (await patch(`/threads/${t.id}`, { title: v.title })) });

  const itemsFor = (t: ThreadDTO): MenuItem[] => {
    const own = wakeups.filter((w) => w.threadId === t.id);
    const sleepItems: MenuItem[] = own.length
      ? [
          {
            label: "Jetzt aufwecken",
            icon: "play",
            onClick: () =>
              void Promise.all(own.map((w) => post(`/automations/${w.id}/run`))).then(() => {
                toast(`„${t.title}“ wird geweckt`);
                setTimeout(() => void reloadWakeups(), 1500);
              }),
          },
          { label: "Nicht mehr schlafen", icon: "x", onClick: () => void Promise.all(own.map((w) => del(`/automations/${w.id}`))).then(() => reloadWakeups()) },
        ]
      : [
          {
            label: "Schlafen lassen",
            icon: "moon",
            onClick: () => {
              if (t.status === "running") return toast("In diesem Chat wird gerade gearbeitet.");
              setForm({
                title: "Schlafen lassen",
                ok: "Schlafen lassen",
                fields: [
                  { key: "when", label: "Wieder melden", type: "select", options: [["1h", "In 1 Stunde"], ["4h", "In 4 Stunden"], ["abend", "Um 18 Uhr"], ["morgen", "Morgen früh um 8 Uhr"], ["woche", "Nächsten Montag um 8 Uhr"]] },
                  { key: "note", label: "Was dann zu tun ist (optional)", type: "textarea", placeholder: "Zum Beispiel: Prüfe, ob die Antwort vom Vermieter da ist." },
                ],
                submit: async (v) => {
                  const at = sleepTarget(v.when ?? "morgen");
                  await post("/automations", { kind: "wake", name: `Schläft: ${t.title}`.slice(0, 120), enabled: true, config: { at: at.toISOString(), threadId: t.id, note: v.note?.trim() || DEFAULT_NOTE } });
                  await reloadWakeups();
                  toast(`Schläft bis ${at.toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`);
                },
              });
            },
          },
        ];
    const dm = t.kind === "dm";
    const home = bots.find((b) => b.id === t.projectId) ?? null;
    return [
      ...(dm && home && opts.onEditBot ? [{ label: `${home.name} bearbeiten`, icon: "edit" as const, onClick: () => opts.onEditBot?.(home.id) }] : []),
      ...(!dm ? [{ label: t.kind === "chat" ? "Thema bearbeiten" : "Umbenennen", icon: "edit" as const, onClick: () => rename(t) }] : []),
      ...(!dm && opts.onBots ? [{ label: "Bots im Chat…", icon: "users" as const, onClick: () => opts.onBots?.(t) }] : []),
      ...(!dm ? [{ label: t.pinned ? "Lospinnen" : "Anpinnen", icon: "pin" as const, onClick: () => void patch(`/threads/${t.id}`, { pinned: !t.pinned }) }] : []),
      { label: "Link kopieren", icon: "link", onClick: () => void navigator.clipboard?.writeText(`${location.origin}/t/${t.id}`).then(() => toast("Link kopiert")) },
      {
        label: "Verlauf zusammenfassen",
        icon: "brain",
        sub: "Die Bots sehen dann eine Zusammenfassung statt des alten Verlaufs",
        onClick: () => {
          toast("Wird zusammengefasst …");
          void post<{ ok: boolean }>(`/threads/${t.id}/compact`, {}).then(
            (r) => toast(r.ok ? "Verlauf zusammengefasst" : "Zu wenig Verlauf zum Zusammenfassen"),
            (err: unknown) => toast(err instanceof Error ? err.message : "Zusammenfassen fehlgeschlagen"),
          );
        },
      },
      ...sleepItems,
      ...(!dm && t.botIds.length <= 1 && bots.length > 1
        ? [
            { sep: true as const },
            { heading: "Bot wechseln" },
            ...bots.map<MenuItem>((b) => ({ label: b.name, checked: t.projectId === b.id, onClick: () => void patch(`/threads/${t.id}`, { projectId: b.id }).then(() => toast(`Jetzt bei ${b.name}`)) })),
          ]
        : []),
      { sep: true },
      {
        label: dm ? "Verlauf löschen" : "Löschen",
        icon: "trash",
        danger: true,
        onClick: () =>
          confirm(
            dm ? "Verlauf löschen" : "Chat löschen",
            dm ? `Der private Chat mit ${home?.name ?? "dem Bot"} wird geleert. Memory und Dateien des Bots bleiben.` : `„${t.title}“ wird mit allen Nachrichten gelöscht. Dateien im Ordner des Bots bleiben erhalten.`,
            dm ? "Leeren" : "Löschen",
            () => {
            void del(`/threads/${t.id}`).then(() => {
              void reloadWakeups();
              if (pathname === `/t/${t.id}`) router.push("/");
            });
          },
          ),
      },
    ];
  };

  const node = (
    <>
      {confirmNode}
      <FormDialog open={Boolean(form)} title={form?.title ?? ""} fields={form?.fields ?? []} okLabel={form?.ok ?? "OK"} onClose={() => setForm(null)} onSubmit={async (v) => { if (form) await form.submit(v); }} />
    </>
  );

  return { itemsFor, rename, node };
}
