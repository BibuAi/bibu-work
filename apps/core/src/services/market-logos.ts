import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Logos für den Marktplatz. Der Browser lädt sie über den Core, damit keine fremden
 * Adressen direkt aus der Oberfläche angesprochen werden und alles gecacht bleibt.
 */

export type Logo = { body: Buffer; type: string };

const MAX_BYTES = 512 * 1024;
const TTL_MS = 24 * 60 * 60_000;
const MISS_TTL_MS = 60 * 60_000;
const MAX_ENTRIES = 600;
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const cache = new Map<string, { logo: Logo | null; at: number }>();
const pending = new Map<string, Promise<Logo | null>>();

function remember(key: string, logo: Logo | null): Logo | null {
  if (cache.size >= MAX_ENTRIES) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(key, { logo, at: Date.now() });
  return logo;
}

export async function cachedLogo(key: string, load: () => Promise<Logo | null>): Promise<Logo | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.logo ? TTL_MS : MISS_TTL_MS)) return hit.logo;
  let p = pending.get(key);
  if (!p) {
    p = load()
      .catch(() => null)
      .then((logo) => remember(key, logo))
      .finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}

function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("fc") || v.startsWith("fd")) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? privateAddress(mapped[1] as string) : false;
  }
  const [a = 0, b = 0] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function publicHost(host: string): Promise<boolean> {
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (isIP(host)) return !privateAddress(host);
  try {
    const addrs = await lookup(host, { all: true });
    return addrs.length > 0 && addrs.every((a) => !privateAddress(a.address));
  } catch {
    return false;
  }
}

function imageType(contentType: string, bytes: Buffer): string | null {
  const t = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (/^image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon|avif)$/.test(t)) return t;
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01) return "image/x-icon";
  return null;
}

/** Lädt ein Bild nur von öffentlichen https Adressen, folgt höchstens drei Weiterleitungen. */
export async function fetchImage(url: string): Promise<Logo | null> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      return null;
    }
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
    if (!(await publicHost(u.hostname))) return null;
    const res = await fetch(u, { redirect: "manual", headers: { accept: "image/*", "user-agent": "bibuwork" }, signal: AbortSignal.timeout(8000) });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) return null;
      current = new URL(next, u).toString();
      continue;
    }
    if (!res.ok || !res.body) return null;
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES) return null;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) return null;
      chunks.push(Buffer.from(chunk));
    }
    const body = Buffer.concat(chunks);
    if (body.length < 32) return null;
    const type = imageType(res.headers.get("content-type") ?? "", body);
    return type ? { body, type } : null;
  }
  return null;
}

export function githubOwnerLogo(owner: string): Promise<Logo | null> {
  if (!OWNER.test(owner)) return Promise.resolve(null);
  return cachedLogo(`gh:${owner.toLowerCase()}`, () => fetchImage(`https://github.com/${owner}.png?size=96`));
}

export function githubOwner(url: string | null | undefined): string | null {
  const m = url?.match(/^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})(?:[/?#]|$)/i);
  return m?.[1] ?? null;
}

/** Reihenfolge der Kandidaten für einen MCP Server: eigenes Icon, GitHub Organisation, Icon der Website. */
export function mcpLogoCandidates(entry: { name: string; icon: string | null; repository: string | null; website: string | null }): Array<() => Promise<Logo | null>> {
  const out: Array<() => Promise<Logo | null>> = [];
  if (entry.icon) {
    const icon = entry.icon;
    out.push(() => fetchImage(icon));
  }
  const ns = entry.name.split("/")[0] ?? "";
  const ghNs = ns.match(/^io\.github\.([A-Za-z0-9-]{1,39})$/i)?.[1];
  const owner = githubOwner(entry.repository) ?? ghNs ?? null;
  if (owner) out.push(() => githubOwnerLogo(owner));
  const hosts = new Set<string>();
  try {
    if (entry.website) hosts.add(new URL(entry.website).hostname);
  } catch {
    // ungültige Website ignorieren
  }
  if (!ghNs && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(ns)) {
    const labels = ns.split(".").reverse();
    hosts.add(labels.slice(-2).join("."));
    hosts.add(labels.join("."));
  }
  for (const h of hosts) {
    if (/github\.(com|io)$/.test(h)) continue;
    out.push(() => fetchImage(`https://${h}/apple-touch-icon.png`));
  }
  return out;
}

export async function firstLogo(candidates: Array<() => Promise<Logo | null>>): Promise<Logo | null> {
  for (const c of candidates) {
    const logo = await c().catch(() => null);
    if (logo) return logo;
  }
  return null;
}
