"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { BotDTO, ThreadDTO } from "@bibu/shared";
import { post, put } from "@/lib/api";
import { BotAvatar } from "../BotAvatar";
import { useApp } from "../AppContext";
import { Icon } from "../Icon";
import { Dialog } from "../ui";

function BotPick({ bot, on, onToggle, home }: { bot: BotDTO; on: boolean; onToggle: () => void; home?: boolean }) {
  return (
    <button type="button" className={`bot-pick${on ? " on" : ""}`} role="checkbox" aria-checked={on} onClick={onToggle}>
      <BotAvatar bot={bot} size={30} />
      <span className="bot-pick-t">
        <span className="bot-pick-n">{bot.name}</span>
        <span className="bot-pick-s">{home ? "Startet den Chat" : bot.label || (bot.primary ? "Haupt-Bot" : "Bot")}</span>
      </span>
      <span className="bot-pick-c">{on && <Icon name="check" />}</span>
    </button>
  );
}

/** A new thread: a topic and the Bots in it. The first chosen Bot is its home. */
export function NewChatDialog({ open, onClose, preset }: { open: boolean; onClose: () => void; preset?: string[] }) {
  const { bots, toast } = useApp();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setTopic("");
    setPicked(preset?.length ? preset : bots[0] ? [bots[0].id] : []);
  }, [open, preset, bots]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function create() {
    const [home, ...rest] = picked;
    if (!home) return toast("Wähl mindestens einen Bot.");
    if (!title.trim()) return toast("Gib dem Thread ein Thema.");
    setBusy(true);
    try {
      const t = await post<ThreadDTO>("/threads", { projectId: home, kind: "thread", title: title.trim(), topic: topic.trim() || undefined, botIds: rest });
      onClose();
      router.push(`/t/${t.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Anlegen fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      title="Neuer Thread"
      onClose={onClose}
      width={480}
      footer={
        <>
          <button className="btn ghost" type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn solid" type="button" disabled={busy || !picked.length || !title.trim()} onClick={() => void create()}>
            Thread starten
          </button>
        </>
      }>
      <form
        className="dlg-body"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}>
        <label className="fld-l">
          <span>Thema</span>
          <input className="fld" value={title} autoFocus placeholder="Zum Beispiel Sommerurlaub 2027" maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="fld-l">
          <span>Worum geht es? (optional)</span>
          <input className="fld" value={topic} placeholder="Zum Beispiel Ziel finden, Unterkunft buchen, Budget 3000 €" maxLength={500} onChange={(e) => setTopic(e.target.value)} />
        </label>
        <div className="fld-l">
          <span>Bots im Chat</span>
          <div className="bot-picks">
            {bots
              .filter((b) => !b.hidden)
              .map((b) => (
                <BotPick key={b.id} bot={b} on={picked.includes(b.id)} home={picked[0] === b.id && picked.length > 1} onToggle={() => toggle(b.id)} />
              ))}
          </div>
          <span className="muted small">Mit mehreren Bots sprichst du einzelne mit @Name an. Bots können auch selbst Threads anlegen, wenn ein Thema eigenständig wird.</span>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/** Which Bots are in a chat. The home Bot stays. */
export function ChatBotsDialog({ open, onClose, thread }: { open: boolean; onClose: () => void; thread: ThreadDTO | null }) {
  const { bots, toast } = useApp();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open && thread) setPicked(thread.botIds);
  }, [open, thread]);
  if (!thread) return null;
  const toggle = (id: string) => id !== thread.projectId && setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  async function save() {
    if (!thread) return;
    setBusy(true);
    try {
      await put(`/threads/${thread.id}/bots`, { botIds: picked });
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Speichern fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      title="Bots im Chat"
      onClose={onClose}
      width={460}
      footer={
        <>
          <button className="btn ghost" type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn solid" type="button" disabled={busy} onClick={() => void save()}>
            Speichern
          </button>
        </>
      }>
      <div className="dlg-body">
        <div className="bot-picks">
          {bots
            .filter((b) => !b.hidden || picked.includes(b.id))
            .map((b) => (
              <BotPick key={b.id} bot={b} on={picked.includes(b.id)} home={b.id === thread.projectId} onToggle={() => toggle(b.id)} />
            ))}
        </div>
        <span className="muted small">Der erste Bot ist das Zuhause des Chats: Er antwortet, wenn du niemanden mit @Name ansprichst, und in seinem Ordner liegen die Dateien.</span>
      </div>
    </Dialog>
  );
}

/** Opens a Bot's private chat, or starts a quick chat with it. */
export function useBotNav() {
  const router = useRouter();
  const { toast, setSideOpen } = useApp();
  const close = () => {
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
  };
  return {
    openDM: async (bot: Pick<BotDTO, "id">) => {
      try {
        const t = await post<ThreadDTO>(`/bots/${bot.id}/dm`, {});
        router.push(`/t/${t.id}`);
        close();
      } catch (err) {
        toast(err instanceof Error ? err.message : "Öffnen fehlgeschlagen");
      }
    },
    /** The chat is created with the first message, so an unused quick chat leaves nothing behind. */
    quickChat: (bot: Pick<BotDTO, "id">) => {
      router.push(`/q/${bot.id}`);
      close();
    },
  };
}
