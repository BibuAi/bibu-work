import { mkdir, readFile, readdir, rm, stat, writeFile, open } from "node:fs/promises";
import path from "node:path";
import { normalizeRelPath, stripWorkspacePrefix } from "@bibu/shared";
import { env } from "./env";

export function resolveInside(root: string, rel: string): string {
  const base = path.resolve(env.DATA_DIR, normalizeRelPath(root));
  const target = path.resolve(base, normalizeRelPath(stripWorkspacePrefix(rel)));
  if (target !== base && !target.startsWith(base + path.sep)) throw new Error(`Pfad außerhalb des Arbeitsbereichs: ${rel}`);
  return target;
}

export async function ensureDir(root: string): Promise<string> {
  const dir = path.resolve(env.DATA_DIR, normalizeRelPath(root));
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function fsRead(root: string, rel: string, encoding: "utf8" | "base64", maxBytes: number) {
  const file = resolveInside(root, rel);
  const st = await stat(file);
  if (!st.isFile()) throw new Error(`Keine Datei: ${rel}`);
  if (st.size <= maxBytes) {
    const buf = await readFile(file);
    return { content: buf.toString(encoding), size: st.size, truncated: false };
  }
  const fh = await open(file, "r");
  try {
    const buf = Buffer.alloc(maxBytes);
    await fh.read(buf, 0, maxBytes, 0);
    return { content: buf.toString(encoding), size: st.size, truncated: true };
  } finally {
    await fh.close();
  }
}

export async function fsWrite(root: string, rel: string, content: string, encoding: "utf8" | "base64") {
  const file = resolveInside(root, rel);
  await mkdir(path.dirname(file), { recursive: true });
  const buf = Buffer.from(content, encoding);
  await writeFile(file, buf);
  const base = path.resolve(env.DATA_DIR, normalizeRelPath(root));
  return { size: buf.length, path: path.relative(base, file).split(path.sep).join("/") };
}

export async function fsList(root: string, rel: string, recursive: boolean) {
  const base = path.resolve(env.DATA_DIR, normalizeRelPath(root));
  const start = resolveInside(root, rel);
  const entries: Array<{ name: string; path: string; type: "file" | "dir"; size: number; mtime: string }> = [];
  async function walk(dir: string, depth: number): Promise<void> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    for (const name of names.sort()) {
      if (entries.length >= 5000) return;
      const full = path.join(dir, name);
      let st;
      try {
        st = await stat(full);
      } catch {
        continue;
      }
      const relPath = path.relative(base, full).split(path.sep).join("/");
      entries.push({ name, path: relPath, type: st.isDirectory() ? "dir" : "file", size: st.size, mtime: st.mtime.toISOString() });
      if (recursive && st.isDirectory() && depth < 12 && name !== "node_modules" && name !== ".git") await walk(full, depth + 1);
    }
  }
  await walk(start, 0);
  return { entries };
}

export async function fsRemove(root: string, rel: string): Promise<boolean> {
  const target = rel ? resolveInside(root, rel) : path.resolve(env.DATA_DIR, normalizeRelPath(root));
  const base = path.resolve(env.DATA_DIR);
  if (target === base || !target.startsWith(base + path.sep)) throw new Error("Dieser Pfad darf nicht gelöscht werden");
  await rm(target, { recursive: true, force: true });
  return true;
}
