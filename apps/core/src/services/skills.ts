import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { skills, type SkillFile } from "@bibu/db";
import { SKILL_NAME, type SkillDTO, type SkillDetail, type SkillSearchHit } from "@bibu/shared";
import { db } from "../db";
import { env } from "../env";

export const SKILL_LIMITS = { files: 80, fileBytes: 512 * 1024, totalBytes: 2 * 1024 * 1024, instructionsChars: 100_000, depth: 8 };

export class SkillError extends Error {}

export type SkillBundle = { name: string; description: string; instructions: string; files: SkillFile[] };
export type SkillSource = "skills.sh" | "github" | "custom";
export type GithubRef = { owner: string; repo: string; branch: string | null; dir: string | null; skillId: string | null };

type Row = typeof skills.$inferSelect;

const SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

export function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("---\n")) return { meta: {}, body: text.trim() };
  const end = text.indexOf("\n---", 4);
  if (end < 0) return { meta: {}, body: text.trim() };
  const head = text.slice(4, end).split("\n");
  const after = text.slice(end + 4);
  const body = after.slice(after.indexOf("\n") + 1).trim();
  const meta: Record<string, string> = {};
  for (let i = 0; i < head.length; i++) {
    const line = head[i] ?? "";
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!m || !m[1]) continue;
    const key = m[1];
    const value = (m[2] ?? "").trim();
    if (value === "|" || value === ">" || value === "|-" || value === ">-" || value === "|+" || value === ">+") {
      const block: string[] = [];
      while (i + 1 < head.length && (/^\s+\S/.test(head[i + 1] ?? "") || (head[i + 1] ?? "") === "")) {
        i++;
        block.push((head[i] ?? "").trim());
      }
      meta[key] = value.startsWith("|") ? block.join("\n").trim() : block.filter(Boolean).join(" ").trim();
      continue;
    }
    if (value === "") continue;
    const quoted = /^"(.*)"$/.exec(value) ?? /^'(.*)'$/.exec(value);
    meta[key] = quoted ? (quoted[1] ?? "").replace(/''/g, "'").replace(/\\"/g, '"') : value;
  }
  return { meta, body };
}

export function safeSkillPath(p: string): string | null {
  if (!p || p.length > 400 || p.includes("\0") || p.includes("\\") || p.startsWith("/") || /^[A-Za-z]:/.test(p)) return null;
  const parts = p.split("/");
  if (parts.length > SKILL_LIMITS.depth) return null;
  if (parts.some((s) => s === "" || s === "." || s === ".." || s.length > 120)) return null;
  return parts.join("/");
}

export function validateBundle(b: SkillBundle): SkillBundle {
  const name = b.name.trim().toLowerCase();
  if (!SKILL_NAME.test(name)) throw new SkillError(`Ungültiger Skill Name „${b.name}“. Erlaubt sind Kleinbuchstaben, Ziffern und Bindestriche.`);
  const description = b.description.trim();
  if (!description) throw new SkillError("Der Skill hat keine Beschreibung (description im Kopf von SKILL.md).");
  if (description.length > 1024) throw new SkillError("Die Beschreibung ist länger als 1024 Zeichen.");
  if (!b.instructions.trim()) throw new SkillError("SKILL.md enthält keine Anweisungen.");
  if (b.instructions.length > SKILL_LIMITS.instructionsChars) throw new SkillError("SKILL.md ist zu groß.");
  if (b.files.length > SKILL_LIMITS.files) throw new SkillError(`Der Skill hat mehr als ${SKILL_LIMITS.files} Dateien.`);
  const seen = new Set<string>();
  let total = 0;
  const files: SkillFile[] = [];
  for (const f of b.files) {
    const path = safeSkillPath(f.path);
    if (!path) throw new SkillError(`Unzulässiger Dateipfad im Skill: ${f.path}`);
    if (path === "SKILL.md" || seen.has(path)) throw new SkillError(`Doppelte Datei im Skill: ${path}`);
    const size = Buffer.from(f.data, "base64").length;
    if (size > SKILL_LIMITS.fileBytes) throw new SkillError(`${path} ist größer als ${SKILL_LIMITS.fileBytes / 1024} KB.`);
    total += size;
    if (total > SKILL_LIMITS.totalBytes) throw new SkillError(`Der Skill ist größer als ${SKILL_LIMITS.totalBytes / 1024 / 1024} MB.`);
    seen.add(path);
    files.push({ path, size, data: f.data });
  }
  return { name, description, instructions: b.instructions.trim(), files };
}

export function parseGithubRef(input: string): GithubRef | null {
  const s = input.trim().replace(/^git\+/, "").replace(/\.git$/, "").replace(/\/+$/, "");
  const url = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i.exec(s);
  const parts = (url ? url[1] ?? "" : s).split("/").filter(Boolean);
  const [owner, repo, ...rest] = parts;
  if (!owner || !repo || !SEGMENT.test(owner) || !SEGMENT.test(repo)) return null;
  if (url && (rest[0] === "tree" || rest[0] === "blob") && rest[1]) {
    const branch = rest[1];
    const tail = rest.slice(2);
    if (!SEGMENT.test(branch)) return null;
    if (tail[tail.length - 1] === "SKILL.md") tail.pop();
    const dir = tail.length ? safeSkillPath(tail.join("/")) : "";
    if (dir === null) return null;
    return { owner, repo, branch, dir, skillId: null };
  }
  if (url) {
    if (rest.length) return null;
    return { owner, repo, branch: null, dir: null, skillId: null };
  }
  if (rest.length > 1) return null;
  const skillId = rest[0] ?? null;
  if (skillId !== null && !SEGMENT.test(skillId)) return null;
  return { owner, repo, branch: null, dir: null, skillId };
}

async function fetchBytes(url: string, headers: Record<string, string>, maxBytes: number): Promise<Buffer> {
  const res = await fetch(url, { headers: { "user-agent": "bibuwork", ...headers }, signal: AbortSignal.timeout(20_000), redirect: "follow" });
  if (res.status === 404) throw new SkillError(`Nicht gefunden: ${url}`);
  if (res.status === 403 || res.status === 429) throw new SkillError("GitHub begrenzt gerade die Anfragen. Später erneut versuchen oder GITHUB_TOKEN setzen.");
  if (!res.ok) throw new SkillError(`Abruf fehlgeschlagen (${res.status}): ${url}`);
  const len = Number(res.headers.get("content-length") ?? "0");
  if (len > maxBytes) throw new SkillError(`Datei zu groß: ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new SkillError(`Datei zu groß: ${url}`);
  return buf;
}

async function githubApi<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const headers: Record<string, string> = { accept: "application/vnd.github+json" };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  const buf = await fetchBytes(`https://api.github.com${path}`, headers, 20 * 1024 * 1024);
  const parsed = schema.safeParse(JSON.parse(buf.toString("utf8")));
  if (!parsed.success) throw new SkillError("Unerwartete Antwort von GitHub");
  return parsed.data;
}

const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

function rawUrl(owner: string, repo: string, branch: string, path: string): string {
  return `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${enc(path)}`;
}

const RepoInfo = z.object({ default_branch: z.string() });
const Tree = z.object({ truncated: z.boolean().optional(), tree: z.array(z.object({ path: z.string(), type: z.string(), size: z.number().optional() })) });

type Resolved = { owner: string; repo: string; branch: string; dir: string; blobs: Array<{ path: string; size: number }> };

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

async function resolveGithub(ref: GithubRef): Promise<Resolved> {
  const branch = ref.branch ?? (await githubApi(`/repos/${ref.owner}/${ref.repo}`, RepoInfo)).default_branch;
  const tree = await githubApi(`/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, Tree);
  const blobs = tree.tree.filter((t) => t.type === "blob").map((t) => ({ path: t.path, size: t.size ?? 0 }));
  const skillDirs = blobs.filter((b) => baseOf(b.path) === "SKILL.md").map((b) => dirOf(b.path));
  let dir: string | undefined;
  if (ref.dir !== null) {
    dir = skillDirs.find((d) => d === ref.dir);
    if (dir === undefined) throw new SkillError(`Unter ${ref.dir || "der Wurzel"} liegt keine SKILL.md.`);
  } else if (ref.skillId) {
    const byDir = skillDirs.filter((d) => baseOf(d) === ref.skillId).sort((a, b) => a.length - b.length);
    dir = byDir[0];
    if (dir === undefined) {
      for (const d of skillDirs.slice(0, 40)) {
        const md = await fetchBytes(rawUrl(ref.owner, ref.repo, branch, d ? `${d}/SKILL.md` : "SKILL.md"), {}, SKILL_LIMITS.fileBytes);
        if (parseFrontmatter(md.toString("utf8")).meta.name === ref.skillId) {
          dir = d;
          break;
        }
      }
    }
    if (dir === undefined) throw new SkillError(`Skill „${ref.skillId}“ wurde in ${ref.owner}/${ref.repo} nicht gefunden.`);
  } else if (skillDirs.length === 1 || skillDirs.includes("")) {
    dir = skillDirs.includes("") ? "" : skillDirs[0];
  } else if (skillDirs.length === 0) {
    throw new SkillError(`${ref.owner}/${ref.repo} enthält keine SKILL.md.`);
  } else {
    throw new SkillError(`${ref.owner}/${ref.repo} enthält ${skillDirs.length} Skills. Gib einen an, zum Beispiel ${ref.owner}/${ref.repo}/${baseOf(skillDirs[0] ?? "")}.`);
  }
  if (dir === undefined) throw new SkillError("Skill nicht gefunden");
  const prefix = dir ? `${dir}/` : "";
  const own = blobs.filter((b) => b.path.startsWith(prefix) && !skillDirs.some((d) => d !== dir && d.startsWith(prefix) && b.path.startsWith(`${d}/`)));
  if (tree.truncated && !dir) throw new SkillError("Das Repository ist zu groß, um es als Ganzes als Skill zu laden.");
  return { owner: ref.owner, repo: ref.repo, branch, dir, blobs: own.map((b) => ({ path: b.path.slice(prefix.length), size: b.size })) };
}

type Cached = { at: number; bundle: SkillBundle; url: string; source: string };
const cache = new Map<string, Cached>();
const CACHE_MS = 10 * 60 * 1000;

function refKey(ref: GithubRef): string {
  return [ref.owner, ref.repo, ref.branch ?? "", ref.dir ?? "", ref.skillId ?? ""].join("|").toLowerCase();
}

export async function fetchGithubSkill(ref: GithubRef, fresh = false): Promise<Cached> {
  const key = refKey(ref);
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit;
  const r = await resolveGithub(ref);
  const md = r.blobs.find((b) => b.path === "SKILL.md");
  if (!md) throw new SkillError("SKILL.md fehlt");
  const others = r.blobs.filter((b) => b.path !== "SKILL.md");
  if (others.length > SKILL_LIMITS.files) throw new SkillError(`Der Skill hat mehr als ${SKILL_LIMITS.files} Dateien.`);
  const total = r.blobs.reduce((n, b) => n + b.size, 0);
  if (total > SKILL_LIMITS.totalBytes + SKILL_LIMITS.fileBytes) throw new SkillError(`Der Skill ist größer als ${SKILL_LIMITS.totalBytes / 1024 / 1024} MB.`);
  const full = (p: string) => (r.dir ? `${r.dir}/${p}` : p);
  const parsed = parseFrontmatter((await fetchBytes(rawUrl(r.owner, r.repo, r.branch, full("SKILL.md")), {}, SKILL_LIMITS.fileBytes)).toString("utf8"));
  const files: SkillFile[] = [];
  for (const b of others) {
    const data = await fetchBytes(rawUrl(r.owner, r.repo, r.branch, full(b.path)), {}, SKILL_LIMITS.fileBytes);
    files.push({ path: b.path, size: data.length, data: data.toString("base64") });
  }
  const bundle = validateBundle({ name: parsed.meta.name ?? baseOf(r.dir || r.repo), description: parsed.meta.description ?? "", instructions: parsed.body, files });
  const entry: Cached = { at: Date.now(), bundle, url: `https://github.com/${r.owner}/${r.repo}/tree/${r.branch}${r.dir ? `/${r.dir}` : ""}`, source: `${r.owner}/${r.repo}` };
  cache.set(key, entry);
  return entry;
}

const SearchResponse = z.object({
  skills: z.array(z.object({ id: z.string(), source: z.string(), skillId: z.string(), name: z.string(), installs: z.number().default(0) })),
});

async function searchOnce(q: string, limit: number): Promise<SkillSearchHit[]> {
  const buf = await fetchBytes(`${env.SKILLS_API_URL.replace(/\/+$/, "")}/api/search?q=${encodeURIComponent(q)}&limit=${limit}`, { accept: "application/json" }, 2 * 1024 * 1024);
  const parsed = SearchResponse.safeParse(JSON.parse(buf.toString("utf8")));
  if (!parsed.success) throw new SkillError("Unerwartete Antwort von skills.sh");
  return parsed.data.skills.map((s) => {
    const [owner, repo, ...rest] = s.source.split("/");
    const installable = Boolean(owner && repo && rest.length === 0 && SEGMENT.test(owner) && SEGMENT.test(repo) && SEGMENT.test(s.skillId));
    return { id: s.id, source: s.source, skillId: s.skillId, name: s.name, installs: s.installs, installable, description: cachedDescription(s.id), logo: owner && SEGMENT.test(owner) ? ownerLogo(owner) : null };
  });
}

export function ownerLogo(owner: string): string {
  return `/api/market/logo/gh/${encodeURIComponent(owner)}`;
}

const descriptions = new Map<string, { text: string | null; at: number }>();
const DESCRIPTION_MS = 24 * 60 * 60 * 1000;

function cachedDescription(id: string): string | null {
  const hit = descriptions.get(id);
  if (hit && Date.now() - hit.at < DESCRIPTION_MS) return hit.text;
  for (const c of cache.values()) if (c.source && id.startsWith(`${c.source}/`) && id.endsWith(`/${c.bundle.name}`)) return c.bundle.description;
  return null;
}

/** Liest nur den Kopf der SKILL.md über raw.githubusercontent.com, ohne GitHub API Kontingent. */
async function fetchDescription(id: string): Promise<string | null> {
  const known = cachedDescription(id);
  if (known !== null) return known;
  let ref: GithubRef;
  try {
    ref = refFromSkillsShId(id);
  } catch {
    return null;
  }
  const dirs = [`skills/${ref.skillId}`, ref.skillId ?? "", `.claude/skills/${ref.skillId}`, ""];
  for (const dir of dirs) {
    try {
      const buf = await fetchBytes(`https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/HEAD/${dir ? `${dir}/` : ""}SKILL.md`, {}, 256 * 1024);
      const { meta } = parseFrontmatter(buf.toString("utf8"));
      if (!dir && meta.name && meta.name !== ref.skillId) continue;
      const text = meta.description?.trim() || null;
      descriptions.set(id, { text, at: Date.now() });
      return text;
    } catch {
      // nächsten Ort probieren
    }
  }
  descriptions.set(id, { text: null, at: Date.now() });
  return null;
}

export async function skillDescriptions(ids: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const queue = [...new Set(ids)].slice(0, 48);
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) out[id] = await fetchDescription(id).catch(() => null);
  };
  await Promise.race([Promise.all(Array.from({ length: 8 }, worker)), new Promise((r) => setTimeout(r, 12_000))]);
  return out;
}

export const FEATURED_QUERIES = ["anthropics", "vercel-labs", "openai"];

export async function searchSkills(query: string): Promise<SkillSearchHit[]> {
  const q = query.trim();
  if (q.length >= 2) return searchOnce(q, 40);
  const lists = await Promise.all(FEATURED_QUERIES.map((f) => searchOnce(f, 20).catch(() => [] as SkillSearchHit[])));
  const seen = new Map<string, SkillSearchHit>();
  for (const s of lists.flat()) if (!seen.has(s.id)) seen.set(s.id, s);
  return [...seen.values()].sort((a, b) => b.installs - a.installs).slice(0, 36);
}

export function refFromSkillsShId(id: string): GithubRef {
  const parts = id.split("/");
  const [owner, repo, ...rest] = parts;
  const skillId = rest.join("/");
  if (!owner || !repo || !SEGMENT.test(owner) || !SEGMENT.test(repo) || !SEGMENT.test(skillId)) throw new SkillError("Dieser Skill liegt nicht in einem GitHub Repository und kann nicht installiert werden.");
  return { owner, repo, branch: null, dir: null, skillId };
}

export async function skillDetail(id: string): Promise<SkillDetail> {
  const c = await fetchGithubSkill(refFromSkillsShId(id));
  const owner = c.source.split("/")[0] ?? "";
  descriptions.set(id, { text: c.bundle.description || null, at: Date.now() });
  return { id, name: c.bundle.name, description: c.bundle.description, source: c.source, url: c.url, files: c.bundle.files.map((f) => f.path), preview: c.bundle.instructions.slice(0, 12000), logo: SEGMENT.test(owner) ? ownerLogo(owner) : null };
}

export function skillDTO(r: Row): SkillDTO {
  const owner = r.source === "custom" || !r.sourceRef ? null : r.source === "skills.sh" ? r.sourceRef.split("/")[0] : (parseGithubRef(r.sourceRef)?.owner ?? null);
  return { id: r.id, name: r.name, description: r.description, source: r.source, sourceRef: r.sourceRef, enabled: r.enabled, files: r.files.map((f) => f.path), updatedAt: r.updatedAt.toISOString(), logo: owner && SEGMENT.test(owner) ? ownerLogo(owner) : null };
}

export async function saveSkill(userId: string, input: SkillBundle, source: SkillSource, sourceRef: string | null): Promise<Row> {
  const b = validateBundle(input);
  const [existing] = await db.select().from(skills).where(and(eq(skills.userId, userId), eq(skills.name, b.name)));
  if (existing) {
    if (existing.source !== source || existing.sourceRef !== sourceRef) throw new SkillError(`Es gibt schon einen Skill „${b.name}“ aus einer anderen Quelle.`);
    const [u] = await db
      .update(skills)
      .set({ description: b.description, instructions: b.instructions, files: b.files, updatedAt: new Date() })
      .where(and(eq(skills.id, existing.id), eq(skills.userId, userId)))
      .returning();
    if (!u) throw new SkillError("Skill konnte nicht aktualisiert werden");
    return u;
  }
  const [row] = await db.insert(skills).values({ userId, name: b.name, description: b.description, source, sourceRef, instructions: b.instructions, files: b.files }).returning();
  if (!row) throw new SkillError("Skill konnte nicht gespeichert werden");
  return row;
}

export async function listSkills(userId: string): Promise<Row[]> {
  return db.select().from(skills).where(eq(skills.userId, userId)).orderBy(desc(skills.updatedAt));
}

export async function enabledSkills(userId: string): Promise<Array<{ name: string; description: string }>> {
  return db
    .select({ name: skills.name, description: skills.description })
    .from(skills)
    .where(and(eq(skills.userId, userId), eq(skills.enabled, true)))
    .orderBy(asc(skills.name));
}

export async function findEnabledSkill(userId: string, name: string): Promise<Row | null> {
  const [row] = await db
    .select()
    .from(skills)
    .where(and(eq(skills.userId, userId), eq(skills.enabled, true), eq(skills.name, name.trim().toLowerCase())));
  return row ?? null;
}
