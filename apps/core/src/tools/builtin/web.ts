import { z } from "zod";
import { defineTool, truncate } from "../types";
import { scrape, search } from "../../services/firecrawl";

export const webFetchTool = defineTool({
  name: "web_fetch",
  category: "web",
  description: "Lädt eine Webseite über Firecrawl und gibt den Inhalt als Markdown Text zurück. Kein JavaScript Klicken, nur lesen.",
  schema: z.object({
    url: z.url(),
    onlyMainContent: z.boolean().default(true),
  }),
  label: (i) => i.url,
  async execute(input, ctx) {
    const r = await scrape(input.url, input.onlyMainContent, ctx.signal);
    return { output: `# ${r.title}\nQuelle: ${r.url}\n\n${truncate(r.markdown, 40_000)}`, summary: r.title };
  },
});

export const webSearchTool = defineTool({
  name: "web_search",
  category: "web",
  description: "Sucht im Web über Firecrawl und liefert Titel, Adresse und Beschreibung der Treffer.",
  schema: z.object({
    query: z.string().min(1),
    limit: z.number().int().min(1).max(20).default(6),
    lang: z.string().default("de"),
  }),
  label: (i) => i.query,
  async execute(input, ctx) {
    const results = await search(input.query, input.limit, input.lang, ctx.signal);
    if (!results.length) return { output: "Keine Treffer.", summary: "0 Treffer" };
    const out = results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.description}`).join("\n");
    return { output: out, summary: `${results.length} Treffer` };
  },
});
