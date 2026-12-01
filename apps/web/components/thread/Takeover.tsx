"use client";

import { useEffect, useRef, useState } from "react";
import { get, post } from "@/lib/api";
import { Icon } from "../Icon";
import { Dialog } from "../ui";

type Shot = { url: string; title: string; data: string };

/** Taking over a Bot's browser: a live picture of the page; clicks, typing and keys go to it.
 *  "Fertig" tells the Bot in the chat that it can go on. */
export function TakeoverDialog({ threadId, open, onClose }: { threadId: string; open: boolean; onClose: () => void }) {
  const [shot, setShot] = useState<Shot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const img = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const s = await get<Shot>(`/threads/${threadId}/browser/shot`);
        if (!alive) return;
        setShot(s);
        setError(null);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
      if (alive) timer = setTimeout(() => void tick(), 900);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [open, threadId]);

  const send = async (input: Record<string, unknown>) => {
    setBusy(true);
    try {
      await post(`/threads/${threadId}/browser/input`, input);
      const s = await get<Shot>(`/threads/${threadId}/browser/shot`);
      setShot(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const done = async () => {
    await post(`/threads/${threadId}/messages`, { text: "Ich habe den Browser übernommen und bin fertig. Mach bitte weiter.", fileIds: [] }).catch(() => undefined);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={1040}
      title={
        <span className="tk-title">
          <Icon name="globe" />
          <span>{shot?.title || "Browser übernehmen"}</span>
        </span>
      }
      footer={
        <div className="tk-foot">
          <span className="muted small">Klick ins Bild klickt auf der Seite. Passwörter tippst du nur hier, der Bot sieht sie nicht.</span>
          <button className="btn solid" onClick={() => void done()}>Fertig, weiter</button>
        </div>
      }>
      <div className="dlg-body tk">
        <div className="tk-bar">
          <button className="icon-btn sm" onClick={() => void send({ type: "back" })} title="Zurück" aria-label="Zurück"><Icon name="chev" className="back-chev" /></button>
          <form
            className="tk-url"
            onSubmit={(e) => {
              e.preventDefault();
              const url = String(new FormData(e.currentTarget).get("url") ?? "").trim();
              if (url) void send({ type: "goto", url });
            }}>
            <input name="url" key={shot?.url} defaultValue={shot?.url ?? ""} spellCheck={false} />
          </form>
          {busy && <span className="spin" />}
        </div>
        <div className="tk-screen">
          {shot ? (
            <img
              ref={img}
              src={`data:image/jpeg;base64,${shot.data}`}
              alt="Seite im Browser des Bots"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                void send({ type: "click", x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
              }}
              onWheel={(e) => void send({ type: "scroll", dy: Math.max(-1200, Math.min(1200, e.deltaY * 2)) })}
            />
          ) : (
            <div className="idle"><Icon name="globe" /><div className="idle-t">{error ?? "Lädt …"}</div></div>
          )}
        </div>
        <form
          className="tk-type"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text) return;
            const t = text;
            setText("");
            void send({ type: "type", text: t });
          }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Text ins angeklickte Feld tippen" type="text" autoComplete="off" />
          <button className="btn sm" type="submit" disabled={!text}>Tippen</button>
          {(["Enter", "Tab", "Backspace"] as const).map((k) => (
            <button key={k} type="button" className="btn sm" onClick={() => void send({ type: "key", key: k })}>{k === "Backspace" ? "⌫" : k}</button>
          ))}
        </form>
        {error && shot && <div className="errline">{error}</div>}
      </div>
    </Dialog>
  );
}
