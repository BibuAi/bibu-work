"use client";

import { useEffect, useState } from "react";
import { post } from "@/lib/api";
import { Icon } from "../Icon";

export type ScreenState = { active: boolean; expiresAt: string | null; frame: string | null; at: string | null };

function left(iso: string | null, now: number): string {
  if (!iso) return "";
  const s = Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000));
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
}

export function ScreenView({ threadId, state, onError }: { threadId: string; state: ScreenState; onError: (msg: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!state.active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.active]);
  if (!state.active && !state.frame) return null;
  return (
    <div className={`screen-live${state.active ? "" : " ended"}`}>
      <div className="screen-head">
        <span className={`status-dot ${state.active ? "running" : "done"}`} />
        <span className="screen-t">{state.active ? "Live Bildschirm" : "Bildschirm Sitzung beendet"}</span>
        {state.active && <span className="screen-s">noch {left(state.expiresAt, now)}</span>}
        {state.active && (
          <button
            className="btn solid sm danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await post(`/threads/${threadId}/screen/stop`);
              } catch (err) {
                onError(err instanceof Error ? err.message : "Stoppen fehlgeschlagen");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Icon name="stop" />Stopp
          </button>
        )}
      </div>
      {state.frame && <img className="screen-img" src={`data:image/jpeg;base64,${state.frame}`} alt="Bildschirm der Box" />}
    </div>
  );
}
