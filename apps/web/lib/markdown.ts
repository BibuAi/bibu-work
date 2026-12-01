import { marked } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import type { MouseEvent } from "react";
import { renderChart } from "./charts";

marked.setOptions({ gfm: true, breaks: true });

let hooked = false;

export function renderMarkdown(src: string): string {
  if (typeof window === "undefined") return "";
  if (!hooked) {
    DOMPurify.addHook("afterSanitizeAttributes", (node) => {
      if (node.tagName === "A") {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    });
    hooked = true;
  }
  const { text, maths } = extractMath(src);
  const html = marked.parse(text, { async: false });
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ["style", "form", "input", "iframe"] });
  return insertMath(decorateCode(clean), maths);
}

type Math = { tex: string; display: boolean };

/** Pulls LaTeX ($…$, $$…$$, \(…\), \[…\]) out before markdown runs, so underscores and
 *  backslashes survive, and leaves letter-only placeholders. Code is left untouched. */
function extractMath(src: string): { text: string; maths: Math[] } {
  const maths: Math[] = [];
  const hold = (tex: string, display: boolean) => `KXMATH${maths.push({ tex: tex.trim(), display }) - 1}XK`;
  const text = src
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/g)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(/\$\$([\s\S]+?)\$\$/g, (_, t: string) => hold(t, true))
        .replace(/\\\[([\s\S]+?)\\\]/g, (_, t: string) => hold(t, true))
        .replace(/\\\(([\s\S]+?)\\\)/g, (_, t: string) => hold(t, false))
        // Inline $…$ only when it looks like maths, so prices like "5 $ oder 10 $" stay text.
        .replace(/(^|[^\\$\w])\$(?=[^\s$])([^\n$]*?[^\s\\$])\$(?![\w$])/g, (_, pre: string, t: string) => `${pre}${hold(t, false)}`);
    })
    .join("");
  return { text, maths };
}

function insertMath(html: string, maths: Math[]): string {
  if (!maths.length) return html;
  return html.replace(/KXMATH(\d+)XK/g, (whole, i: string) => {
    const m = maths[Number(i)];
    if (!m) return whole;
    return katex.renderToString(m.tex, { displayMode: m.display, throwOnError: false, output: "html", strict: "ignore", trust: false });
  });
}

const LANGS: Record<string, string> = { js: "JavaScript", ts: "TypeScript", tsx: "TSX", jsx: "JSX", py: "Python", sh: "Shell", bash: "Bash", json: "JSON", yml: "YAML", yaml: "YAML", sql: "SQL", html: "HTML", css: "CSS", md: "Markdown" };

/** Wraps code blocks in a card with the language and a copy button (handled by onCodeClick). */
function decorateCode(html: string): string {
  if (!html.includes("<pre")) return html;

  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  for (const pre of tpl.content.querySelectorAll("pre")) {
    const lang = /language-([\w+-]+)/.exec(pre.querySelector("code")?.className ?? "")?.[1] ?? "";
    const source = pre.querySelector("code")?.textContent ?? pre.textContent ?? "";
    if (lang === "chart") {
      // A native chart; renderChart escapes everything it puts into the markup.
      const box = document.createElement("template");
      box.innerHTML = renderChart(source);
      pre.replaceWith(box.content);
      continue;
    }
    if (lang === "mermaid") {
      const diagram = document.createElement("div");
      diagram.className = "diagram";
      diagram.dataset.src = source;
      diagram.innerHTML = '<div class="diagram-wait">Diagramm wird gezeichnet…</div>';
      pre.replaceWith(diagram);
      continue;
    }
    const card = document.createElement("div");
    card.className = "codebox";
    const head = document.createElement("div");
    head.className = "codebox-head";
    const label = document.createElement("span");
    label.textContent = LANGS[lang.toLowerCase()] ?? (lang || "Code");
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "codebox-copy";
    copy.dataset.copy = "";
    copy.textContent = "Kopieren";
    head.append(label, copy);
    pre.replaceWith(card);
    card.append(head, pre);
  }
  return tpl.innerHTML;
}

/** Click handler for rendered markdown: copies a code block when its button is pressed. */
export function onCodeClick(e: MouseEvent) {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-copy]");
  const code = btn?.closest(".codebox")?.querySelector("pre")?.textContent;
  if (!btn || code == null) return;
  void navigator.clipboard?.writeText(code).then(() => {
    btn.textContent = "Kopiert";
    btn.classList.add("done");
    setTimeout(() => {
      btn.textContent = "Kopieren";
      btn.classList.remove("done");
    }, 1400);
  });
}
