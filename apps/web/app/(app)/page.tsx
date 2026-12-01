"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { ThreadDTO } from "@bibu/shared";
import { post } from "@/lib/api";
import { useApp } from "@/components/AppContext";
import { ThreadView } from "@/components/thread/ThreadView";

/** The start opens the private chat with the main Bot, like opening a messenger. */
export default function HomePage() {
  const { bots } = useApp();
  const router = useRouter();
  const done = useRef(false);
  const main = bots.find((b) => b.primary) ?? null;
  useEffect(() => {
    if (!main || done.current) return;
    done.current = true;
    void post<ThreadDTO>(`/bots/${main.id}/dm`, {}).then((t) => router.replace(`/t/${t.id}`), () => (done.current = false));
  }, [main, router]);
  return main ? null : <ThreadView />;
}
