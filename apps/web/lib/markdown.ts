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

// Boxes from quotes that start with a marker, like GitHub alerts: "> [!TIPP] Optionaler Titel".
const CALLOUTS: Record<string, { kind: string; title: string; icon: string }> = {};
const ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  tip: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3Z"/>',
  important: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  warn: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16h.01"/>',
  ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.5 2.5L16 9.5"/>',
  danger: '<path d="M8.6 3h6.8L21 8.6v6.8L15.4 21H8.6L3 15.4V8.6L8.6 3Z"/><path d="M12 8v5M12 16h.01"/>',
};
for (const [kind, title, names] of [
  ["info", "Hinweis", ["NOTE", "HINWEIS", "INFO"]],
  ["tip", "Tipp", ["TIP", "TIPP"]],
  ["important", "Wichtig", ["IMPORTANT", "WICHTIG"]],
  ["warn", "Achtung", ["WARNING", "WARNUNG", "ACHTUNG"]],
  ["ok", "Erledigt", ["SUCCESS", "ERFOLG", "OK", "FERTIG"]],
  ["danger", "Vorsicht", ["CAUTION", "GEFAHR", "VORSICHT"]],
] as const) {
  for (const n of names) CALLOUTS[n] = { kind, title, icon: ICONS[kind] };
}

function decorateCallouts(root: DocumentFragment) {
  for (const quote of root.querySelectorAll("blockquote")) {
    const first = quote.querySelector("p");
    const head = first?.firstChild;
    if (!first || !head || head.nodeType !== Node.TEXT_NODE) continue;
    const m = /^\s*\[!([A-Za-zÄÖÜäöü]+)\][ \t]*([^\n]*)/.exec(head.textContent ?? "");
    const def = m ? CALLOUTS[m[1]!.toUpperCase()] : undefined;
    if (!m || !def) continue;
    head.textContent = (head.textContent ?? "").slice(m[0].length).replace(/^\s+/, "");
    if (!head.textContent) head.remove();
    if (first.firstChild?.nodeName === "BR") first.firstChild.remove();
    if (!first.textContent?.trim() && !first.querySelector("img")) first.remove();
    const box = document.createElement("div");
    box.className = `callout callout-${def.kind}`;
    const title = document.createElement("div");
    title.className = "callout-title";
    title.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${def.icon}</svg>`;
    title.append(document.createTextNode(m[2]?.trim() || def.title));
    const body = document.createElement("div");
    body.className = "callout-body";
    body.append(...quote.childNodes);
    box.append(title, body);
    quote.replaceWith(box);
  }
}

/** Code blocks become cards with the language and a copy button (handled by onCodeClick), chart
 *  and mermaid blocks become drawings, marked quotes become boxes. */
function decorateCode(html: string): string {
  if (!html.includes("<pre") && !html.includes("[!")) return html;

  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  decorateCallouts(tpl.content);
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
