"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../Icon";
import { BIBU_KIT_CSS } from "@/lib/bibuKit";

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; img-src data: blob:; font-src data: https://fonts.gstatic.com; media-src data: blob:";

/** `kit` adds the Bibu UI kit (views from render_html); files are shown as they are. */
export function frameDoc(html: string, autoHeight: boolean, kit = false): string {
  const sizer = autoHeight
    ? `<script>(function(){function p(){parent.postMessage({bibuHeight:Math.ceil(document.documentElement.scrollHeight)},"*")}new ResizeObserver(p).observe(document.documentElement);addEventListener("load",p);p()})();</script>`
    : "";
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width,initial-scale=1">${kit ? `<style>${BIBU_KIT_CSS}</style>` : `<style>html,body{margin:0;font-family:"Instrument Sans",system-ui,sans-serif;color:#15191B;background:#fff}body{padding:14px}</style>`}`;
  if (/<html[\s>]/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${head}`).replace(/<\/body>/i, `${sizer}</body>`) + (/<\/body>/i.test(html) ? "" : sizer);
  }
  return `<!doctype html><html><head>${head}</head><body>${html}${sizer}</body></html>`;
}

export function SandboxFrame({ html, className, autoHeight, kit }: { html: string; className?: string; autoHeight?: boolean; kit?: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const doc = useMemo(() => frameDoc(html, Boolean(autoHeight), kit), [html, autoHeight, kit]);
  useEffect(() => {
    if (!autoHeight) return;
    const onMsg = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const h = (e.data as { bibuHeight?: number } | null)?.bibuHeight;
      if (typeof h === "number") setHeight(Math.min(Math.max(h, 60), 900));
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [autoHeight]);
  return (
    <iframe
      ref={ref}
      className={className}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={doc}
      style={autoHeight && height ? { height } : undefined}
      title="HTML"
    />
  );
}

export function HtmlCard({ title, html, onOpen }: { title: string; html: string; onOpen: () => void }) {
  const [code, setCode] = useState(false);
  return (
    <div className={`hcard ready${code ? " code" : ""}`}>
      <div className="hcard-head">
        <span className="hcard-title">{title}</span>
        <button className="hbtn" aria-pressed={code} onClick={() => setCode(!code)}>Code</button>
        <button className="hbtn" onClick={() => void navigator.clipboard?.writeText(html)}>Kopieren</button>
        <button className="hbtn" onClick={onOpen} title="In der Seitenleiste öffnen"><Icon name="panel" /></button>
      </div>
      <SandboxFrame html={html} className="hframe" autoHeight kit />
      <div className="hcode"><div><pre>{html}</pre></div></div>
    </div>
  );
}
