"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { ThreadDTO } from "@bibu/shared";
import { post } from "@/lib/api";
import { useApp } from "@/components/AppContext";
import { ThreadView } from "@/components/thread/ThreadView";

/** The start opens the newest chat, like opening a messenger; without one, the first Bot's private chat. */
export default function HomePage() {
  const { bots, threads } = useApp();
  const router = useRouter();
  const done = useRef(false);
  const main = bots[0] ?? null;
  useEffect(() => {
    if (!main || done.current) return;
    done.current = true;
    const newest = [...threads].filter((t) => t.kind !== "sub" && !t.parentThreadId).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))[0];
    if (newest) return router.replace(`/t/${newest.id}`);
    void post<ThreadDTO>(`/bots/${main.id}/dm`, {}).then((t) => router.replace(`/t/${t.id}`), () => (done.current = false));
  }, [main, threads, router]);
  return main ? null : <ThreadView />;
}
