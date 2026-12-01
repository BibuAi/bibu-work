import { marked } from "marked";
import DOMPurify from "dompurify";
import type { MouseEvent } from "react";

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
  const html = marked.parse(src, { async: false });
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ["style", "form", "input", "iframe"] });
  return decorateCode(clean);
}

const LANGS: Record<string, string> = { js: "JavaScript", ts: "TypeScript", tsx: "TSX", jsx: "JSX", py: "Python", sh: "Shell", bash: "Bash", json: "JSON", yml: "YAML", yaml: "YAML", sql: "SQL", html: "HTML", css: "CSS", md: "Markdown" };

/** Wraps code blocks in a card with the language and a copy button (handled by onCodeClick). */
function decorateCode(html: string): string {
  if (!html.includes("<pre")) return html;
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  for (const pre of tpl.content.querySelectorAll("pre")) {
    const lang = /language-([\w+-]+)/.exec(pre.querySelector("code")?.className ?? "")?.[1] ?? "";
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
