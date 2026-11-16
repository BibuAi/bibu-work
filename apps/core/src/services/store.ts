import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { projects, threads } from "@bibu/db";
import { normalizeRelPath, stripWorkspacePrefix } from "@bibu/shared";
import { db } from "../db";
import { env } from "../env";
import { PRIVATE_LABEL, runnerHub } from "../runner/hub";
import type { RunnerClient } from "../runner/client";
import { NoRunnerError, runnerForThread } from "./workspace";

export type WorkspaceEntry = { name: string; path: string; type: "file" | "dir"; size: number; mtime: string };

export interface WorkspaceStore {
  readonly root: string;
  readonly runnerId: string | null;
  read(rel: string, maxBytes?: number): Promise<Buffer>;
  size(rel: string): Promise<number | null>;
  write(rel: string, data: Buffer): Promise<void>;
  list(): Promise<WorkspaceEntry[]>;
  removeAll(): Promise<void>;
}

const HIDDEN = new Set([".bibu", "node_modules", ".git"]);
const MAX_READ = 64 * 1024 * 1024;

export function absPath(root: string, rel: string): string {
  const base = path.resolve(env.DATA_DIR, normalizeRelPath(root));
  const target = path.resolve(base, normalizeRelPath(stripWorkspacePrefix(rel)));
  if (target !== base && !target.startsWith(base + path.sep)) throw new Error("Pfad außerhalb des Arbeitsbereichs");
  return target;
}

function visible(e: WorkspaceEntry): boolean {
  return !e.path.split("/").some((part) => HIDDEN.has(part));
}

class LocalStore implements WorkspaceStore {
  constructor(
    readonly root: string,
    readonly runnerId: string | null,
  ) {}

  async read(rel: string, maxBytes = MAX_READ): Promise<Buffer> {
    const file = absPath(this.root, rel);
    const st = await stat(file);
    if (!st.isFile()) throw new Error(`Keine Datei: ${rel}`);
    if (st.size > maxBytes) throw new Error(`${rel} ist zu groß`);
    return readFile(file);
  }

  async size(rel: string): Promise<number | null> {
    const st = await stat(absPath(this.root, rel)).catch(() => null);
    return st?.isFile() ? st.size : null;
  }

  async write(rel: string, data: Buffer): Promise<void> {
    const target = absPath(this.root, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }

  async list(): Promise<WorkspaceEntry[]> {
    const base = path.resolve(env.DATA_DIR, normalizeRelPath(this.root));
    const entries: WorkspaceEntry[] = [];
    const walk = async (dir: string, depth: number): Promise<void> => {
      const names = await readdir(dir).catch(() => [] as string[]);
      for (const n of names.sort((a, b) => a.localeCompare(b, "de"))) {
        if (HIDDEN.has(n)) continue;
        const full = path.join(dir, n);
        const st = await stat(full).catch(() => null);
        if (!st) continue;
        entries.push({ name: n, path: path.relative(base, full).split(path.sep).join("/"), type: st.isDirectory() ? "dir" : "file", size: st.size, mtime: st.mtime.toISOString() });
        if (st.isDirectory() && depth < 5 && entries.length < 2000) await walk(full, depth + 1);
      }
    };
    await walk(base, 0);
    return entries;
  }

  async removeAll(): Promise<void> {
    await rm(path.resolve(env.DATA_DIR, normalizeRelPath(this.root)), { recursive: true, force: true });
  }
}

class RunnerStore implements WorkspaceStore {
  constructor(
    readonly root: string,
    private runner: RunnerClient,
  ) {}

  get runnerId(): string {
    return this.runner.info.id;
  }

  async read(rel: string, maxBytes = MAX_READ): Promise<Buffer> {
    const r = await this.runner.readFile(this.root, normalizeRelPath(stripWorkspacePrefix(rel)), "base64", maxBytes);
    if (r.truncated) throw new Error(`${rel} ist zu groß`);
    return Buffer.from(r.content, "base64");
  }

  async size(rel: string): Promise<number | null> {
    try {
      return (await this.runner.readFile(this.root, normalizeRelPath(stripWorkspacePrefix(rel)), "base64", 1)).size;
    } catch {
      return null;
    }
  }

  async write(rel: string, data: Buffer): Promise<void> {
    await this.runner.writeFile(this.root, normalizeRelPath(stripWorkspacePrefix(rel)), data.toString("base64"), "base64");
  }

  async list(): Promise<WorkspaceEntry[]> {
    const entries = await this.runner.listFiles(this.root, "", true).catch((err: unknown) => {
      if ((err as { message?: string }).message?.includes("nicht gefunden")) return [];
      throw err;
    });
    return entries.filter(visible).slice(0, 2000);
  }

  async removeAll(): Promise<void> {
    await this.runner.removePath(this.root, "");
  }
}

function storeOn(root: string, runner: RunnerClient): WorkspaceStore {
  return runner.info.capabilities.includes("shared-data") ? new LocalStore(root, runner.info.id) : new RunnerStore(root, runner);
}

export async function storeForThread(userId: string, threadId: string, root: string): Promise<WorkspaceStore> {
  return storeOn(root, await runnerForThread(threadId, userId));
}

export async function storeForProject(userId: string, projectId: string, root: string): Promise<WorkspaceStore> {
  const [p] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.userId, userId)));
  if (!p) throw new Error("Projekt nicht gefunden");
  if (p.runnerId) {
    const r = runnerHub.get(p.runnerId);
    if (!r) throw new NoRunnerError(`Der Runner „${p.runnerId}“ dieses Projekts ist nicht verbunden.`);
    if (r.info.labels.includes(PRIVATE_LABEL) !== p.private) throw new NoRunnerError("Der Runner dieses Projekts erfüllt die Privat Regel nicht mehr.");
    return storeOn(root, r);
  }
  const selected = runnerHub.select({ privat: p.private, capabilities: ["docker"] }) ?? runnerHub.select({ privat: p.private, capabilities: ["fs"] });
  if (!selected) throw new NoRunnerError(p.private ? "Kein privat Runner verbunden." : "Kein Runner verbunden.");
  await db.update(projects).set({ runnerId: selected.info.id }).where(eq(projects.id, p.id));
  return storeOn(root, selected);
}

export async function storeForRoot(userId: string, root: string): Promise<WorkspaceStore> {
  const parts = normalizeRelPath(root).split("/");
  if (parts[0] !== "users" || parts[1] !== userId || !parts[3]) throw new Error("Unbekannter Arbeitsbereich");
  if (parts[2] === "projects") return storeForProject(userId, parts[3], root);
  if (parts[2] === "threads") {
    const [t] = await db.select({ id: threads.id }).from(threads).where(and(eq(threads.id, parts[3]), eq(threads.userId, userId)));
    if (!t) throw new Error("Thread nicht gefunden");
    return storeForThread(userId, t.id, root);
  }
  throw new Error("Unbekannter Arbeitsbereich");
}
