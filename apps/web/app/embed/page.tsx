"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { renderDiagrams } from "@/lib/diagrams";
import { onCodeClick, renderMarkdown } from "@/lib/markdown";

// Renders one piece of an answer (formulas, charts, diagrams) for the iPhone app, which shows it in
// a WebView. The app hands over the markdown as window.__BIBU_MD (or a postMessage {md}) and gets
// the height back, so formulas and charts look exactly like on the web. No data, no login.
type RN = { ReactNativeWebView?: { postMessage: (s: string) => void } };

export default function Embed() {
  const [md, setMd] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const w = window as unknown as { __BIBU_MD?: string };
    if (typeof w.__BIBU_MD === "string") setMd(w.__BIBU_MD);
    if (new URLSearchParams(location.search).get("dark") === "1") document.documentElement.dataset.embedDark = "1";
    const onMsg = (e: Event) => {
      const data = (e as MessageEvent).data;
      if (typeof data !== "string") return;
      try {
        const d = JSON.parse(data) as { md?: unknown };
        if (typeof d.md === "string") setMd(d.md);
      } catch {
        return;
      }
    };
    window.addEventListener("message", onMsg);
    document.addEventListener("message", onMsg);
    return () => {
      window.removeEventListener("message", onMsg);
      document.removeEventListener("message", onMsg);
    };
  }, []);

  const html = useMemo(() => (md === null ? "" : renderMarkdown(md)), [md]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    void renderDiagrams(el);
    const post = () => (window as unknown as RN).ReactNativeWebView?.postMessage(JSON.stringify({ h: Math.ceil(el.getBoundingClientRect().height) + 4 }));
    const ro = new ResizeObserver(post);
    ro.observe(el);
    post();
    return () => ro.disconnect();
  }, [html]);

  return (
    <div className="embed">
      <div ref={ref} className="md" onClick={onCodeClick} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
