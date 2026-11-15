import { env } from "../env";

function headers(): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (env.FIRECRAWL_API_KEY) h.authorization = `Bearer ${env.FIRECRAWL_API_KEY}`;
  return h;
}

const base = () => env.FIRECRAWL_API_URL.replace(/\/+$/, "");

async function post<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Firecrawl ${path} fehlgeschlagen (${res.status}): ${text.slice(0, 500)}`);
  return JSON.parse(text) as T;
}

export async function scrape(url: string, onlyMainContent: boolean, signal: AbortSignal) {
  const j = await post<{ success: boolean; error?: string; data?: { markdown?: string; metadata?: { title?: string; sourceURL?: string; statusCode?: number } } }>(
    "/v1/scrape",
    { url, formats: ["markdown"], onlyMainContent, timeout: 60_000 },
    signal,
  );
  if (!j.success || !j.data) throw new Error(j.error ?? "Firecrawl lieferte keinen Inhalt");
  return { markdown: j.data.markdown ?? "", title: j.data.metadata?.title ?? url, url: j.data.metadata?.sourceURL ?? url, status: j.data.metadata?.statusCode ?? null };
}

export async function search(query: string, limit: number, lang: string, signal: AbortSignal) {
  const j = await post<{ success: boolean; error?: string; data?: Array<{ url: string; title?: string; description?: string }> | { web?: Array<{ url: string; title?: string; description?: string }> } }>(
    "/v1/search",
    { query, limit, lang },
    signal,
  );
  if (!j.success) throw new Error(j.error ?? "Firecrawl Suche fehlgeschlagen");
  const list = Array.isArray(j.data) ? j.data : (j.data?.web ?? []);
  return list.map((r) => ({ url: r.url, title: r.title ?? r.url, description: r.description ?? "" }));
}
