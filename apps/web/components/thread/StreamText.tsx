"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { onCodeClick, renderMarkdown } from "@/lib/markdown";
import { renderDiagrams } from "@/lib/diagrams";

function splitBlocks(text: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!fence && line.trim() === "" && current.length) {
      blocks.push(current.join("\n"));
      current = [];
      continue;
    }
    if (line.trim() !== "" || current.length) current.push(line);
  }
  if (current.length) blocks.push(current.join("\n"));
  return blocks;
}

const MarkdownBlock = memo(function MarkdownBlock({ text }: { text: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => void renderDiagrams(ref.current), [html]);
  return <div ref={ref} className="md-in" onClick={onCodeClick} dangerouslySetInnerHTML={{ __html: html }} />;
});

function Words({ text }: { text: string }) {
  const tokens = text.split(/(\s+)/);
  return <p className="md-live">{tokens.map((t, i) => (/^\s*$/.test(t) ? t : <span className="w" key={i}>{t}</span>))}</p>;
}

export const StreamText = memo(function StreamText({ text, streaming }: { text: string; streaming: boolean }) {
  const blocks = useMemo(() => (streaming ? splitBlocks(text) : []), [text, streaming]);
  if (!streaming) return <div className="md"><MarkdownBlock text={text} /></div>;
  const done = text.endsWith("\n\n") ? blocks : blocks.slice(0, -1);
  const live = text.endsWith("\n\n") ? "" : (blocks[blocks.length - 1] ?? "");
  return (
    <div className="md">
      {done.map((b, i) => <MarkdownBlock key={`b${i}`} text={b} />)}
      {live && <Words key={`live${done.length}`} text={live} />}
    </div>
  );
});
