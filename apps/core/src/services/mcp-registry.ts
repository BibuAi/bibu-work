import { z } from "zod";
import type { McpRegistryEntry, McpRegistryInput, McpRegistryRemote } from "@bibu/shared";
import { env } from "../env";

export class McpRegistryError extends Error {}

const Input = z.object({
  description: z.string().optional(),
  isRequired: z.boolean().optional(),
  isSecret: z.boolean().optional(),
  default: z.string().optional(),
  value: z.string().optional(),
  placeholder: z.string().optional(),
});

const Remote = z.object({
  type: z.string(),
  url: z.string(),
  headers: z.array(Input.extend({ name: z.string() })).optional(),
  variables: z.record(z.string(), Input).optional(),
});

const Server = z.object({
  name: z.string(),
  title: z.string().optional(),
  description: z.string().default(""),
  version: z.string().default(""),
  websiteUrl: z.string().optional(),
  repository: z.object({ url: z.string().optional() }).partial().optional(),
  remotes: z.array(Remote).optional(),
  packages: z.array(z.unknown()).optional(),
  icons: z.array(z.object({ src: z.string(), theme: z.string().optional() }).passthrough()).optional(),
});

const ListResponse = z.object({ servers: z.array(z.object({ server: Server })), metadata: z.object({ nextCursor: z.string().optional() }).partial().optional() });
const OneResponse = z.object({ server: Server });

type ServerT = z.infer<typeof Server>;
type RemoteT = z.infer<typeof Remote>;

export const FEATURED_SERVERS = [
  "com.notion/mcp",
  "app.linear/linear",
  "com.atlassian/atlassian-mcp-server",
  "io.github.upstash/context7",
  "com.cloudflare.mcp/mcp",
  "co.huggingface/hf-mcp-server",
  "com.stripe/mcp",
  "com.paypal.mcp/mcp",
  "com.canva.mcp/mcp",
  "com.supabase/mcp",
  "com.zapier/mcp",
];

const PLACEHOLDER = /\{([A-Za-z0-9_.-]{1,60})\}/g;

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "").filter(Boolean))];
}

export function remoteInputs(r: RemoteT): McpRegistryInput[] {
  const out: McpRegistryInput[] = [];
  const seen = new Set<string>();
  const add = (i: McpRegistryInput) => {
    if (seen.has(i.key)) return;
    seen.add(i.key);
    out.push(i);
  };
  for (const v of placeholders(r.url)) {
    const meta = r.variables?.[v];
    add({ key: `var:${v}`, label: v, description: meta?.description ?? "", required: meta?.isRequired ?? true, secret: meta?.isSecret ?? false, placeholder: meta?.default ?? "" });
  }
  for (const h of r.headers ?? []) {
    const vars = h.value ? placeholders(h.value) : [];
    if (h.value && vars.length === 0) continue;
    if (vars.length === 0) {
      add({ key: `header:${h.name}`, label: h.name, description: h.description ?? "", required: h.isRequired ?? false, secret: h.isSecret ?? false, placeholder: h.default ?? h.placeholder ?? "" });
      continue;
    }
    for (const v of vars) {
      const meta = r.variables?.[v];
      add({ key: `var:${v}`, label: v, description: meta?.description ?? h.description ?? "", required: meta?.isRequired ?? h.isRequired ?? true, secret: meta?.isSecret ?? h.isSecret ?? false, placeholder: meta?.default ?? "" });
    }
  }
  return out;
}

function toRemote(r: RemoteT): McpRegistryRemote | null {
  const transport = r.type === "streamable-http" ? "http" : r.type === "sse" ? "sse" : null;
  if (!transport) return null;
  return { transport, url: r.url, inputs: remoteInputs(r) };
}

const GENERIC = new Set(["mcp", "mcp-server", "server", "remote", "remote-mcp"]);
const TLD = new Set(["com", "app", "io", "co", "ai", "github", "org", "net", "dev"]);

export function baseName(registryName: string): string {
  const parts = registryName.split("/");
  const last = parts[parts.length - 1] ?? registryName;
  if (!GENERIC.has(last.toLowerCase())) return last;
  const domain = (parts[0] ?? "").split(".").filter((p) => !TLD.has(p) && !GENERIC.has(p));
  return domain[0] ?? last;
}

function pickIcon(s: ServerT): string | null {
  const icons = (s.icons ?? []).filter((i) => /^https:\/\//.test(i.src));
  return (icons.find((i) => i.theme !== "dark") ?? icons[0])?.src ?? null;
}

function toEntry(s: ServerT): McpRegistryEntry {
  const remotes = (s.remotes ?? []).map(toRemote).filter((r): r is McpRegistryRemote => r !== null);
  return {
    name: s.name,
    title: s.title?.trim() || baseName(s.name).replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    description: s.description,
    version: s.version,
    repository: s.repository?.url || null,
    website: s.websiteUrl ?? null,
    icon: pickIcon(s),
    logo: `/api/market/logo/mcp?name=${encodeURIComponent(s.name)}`,
    remotes,
    localOnly: remotes.length === 0 && (s.packages?.length ?? 0) > 0,
  };
}

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`${env.MCP_REGISTRY_URL.replace(/\/+$/, "")}${path}`, { headers: { accept: "application/json", "user-agent": "bibuwork" }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) throw new McpRegistryError("Server nicht in der Registry gefunden");
  if (!res.ok) throw new McpRegistryError(`MCP Registry antwortet mit ${res.status}`);
  const text = await res.text();
  if (text.length > 5 * 1024 * 1024) throw new McpRegistryError("Antwort der MCP Registry ist zu groß");
  return JSON.parse(text) as unknown;
}

export async function registryServer(name: string): Promise<McpRegistryEntry> {
  const parsed = OneResponse.safeParse(await getJson(`/v0/servers/${encodeURIComponent(name)}/versions/latest`));
  if (!parsed.success) throw new McpRegistryError("Unerwartete Antwort der MCP Registry");
  return toEntry(parsed.data.server);
}

export async function searchRegistry(query: string, cursor: string | null): Promise<{ entries: McpRegistryEntry[]; next: string | null }> {
  const q = query.trim();
  if (!q && !cursor) {
    const list = await Promise.all(FEATURED_SERVERS.map((n) => registryServer(n).catch(() => null)));
    return { entries: list.filter((e): e is McpRegistryEntry => e !== null), next: null };
  }
  const params = new URLSearchParams({ limit: "40", version: "latest" });
  if (q) params.set("search", q);
  if (cursor) params.set("cursor", cursor);
  const parsed = ListResponse.safeParse(await getJson(`/v0/servers?${params.toString()}`));
  if (!parsed.success) throw new McpRegistryError("Unerwartete Antwort der MCP Registry");
  const entries = parsed.data.servers.map((x) => toEntry(x.server)).sort((a, b) => Number(b.remotes.length > 0) - Number(a.remotes.length > 0));
  return { entries, next: parsed.data.metadata?.nextCursor ?? null };
}

export function fillRemote(remote: McpRegistryRemote, raw: RemoteT, values: Record<string, string>): { url: string; headers: Record<string, string> } {
  const val = (key: string): string => (values[key] ?? "").trim();
  for (const i of remote.inputs) if (i.required && !val(i.key)) throw new McpRegistryError(`${i.label} fehlt`);
  const subst = (text: string) => text.replace(PLACEHOLDER, (_, v: string) => val(`var:${v}`));
  const url = subst(raw.url);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new McpRegistryError("Die Adresse des Servers ist ungültig");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new McpRegistryError("Nur http und https werden unterstützt");
  const headers: Record<string, string> = {};
  for (const h of raw.headers ?? []) {
    const v = h.value ? subst(h.value) : val(`header:${h.name}`);
    if (!v.trim() || /[\r\n]/.test(v)) continue;
    if (h.value && placeholders(h.value).some((p) => !val(`var:${p}`))) continue;
    headers[h.name] = v;
  }
  return { url, headers };
}

export async function registryRemote(name: string, index: number): Promise<{ entry: McpRegistryEntry; remote: McpRegistryRemote; raw: RemoteT }> {
  const parsed = OneResponse.safeParse(await getJson(`/v0/servers/${encodeURIComponent(name)}/versions/latest`));
  if (!parsed.success) throw new McpRegistryError("Unerwartete Antwort der MCP Registry");
  const usable = (parsed.data.server.remotes ?? []).filter((r) => toRemote(r) !== null);
  const raw = usable[index];
  const remote = raw ? toRemote(raw) : null;
  if (!raw || !remote) throw new McpRegistryError("Dieser Server bietet keinen entfernten Zugang. Lokale Server (npm, pip, Docker) unterstützt BibuWork nicht.");
  return { entry: toEntry(parsed.data.server), remote, raw };
}

export function installName(entry: McpRegistryEntry, taken: Set<string>): string {
  const base = baseName(entry.name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "mcp";
  if (!taken.has(base)) return base;
  for (let i = 2; i < 100; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  throw new McpRegistryError("Kein freier Name für den Server");
}
