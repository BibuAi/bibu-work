import { mkdir, readFile, stat, writeFile, rm } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { files } from "@bibu/db";
import { normalizeRelPath, stripWorkspacePrefix, type FileDTO } from "@bibu/shared";
import { db } from "../db";
import { env } from "../env";

const types: Record<string, string> = {
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
  xml: "application/xml",
  js: "text/javascript",
  ts: "text/plain",
  py: "text/x-python",
  sh: "text/x-shellscript",
  yaml: "text/yaml",
  yml: "text/yaml",
  log: "text/plain",
  css: "text/css",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  eml: "message/rfc822",
};

export function mediaTypeFor(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return types[ext] ?? "application/octet-stream";
}

export function isTextType(mediaType: string): boolean {
  return mediaType.startsWith("text/") || ["application/json", "application/xml", "image/svg+xml"].includes(mediaType);
}

export function fileHeaders(name: string, mediaType: string, size: number, download: boolean): Record<string, string> {
  const h: Record<string, string> = {
    "content-type": isTextType(mediaType) ? `${mediaType}; charset=utf-8` : mediaType,
    "content-length": String(size),
    "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=30",
  };
  if (mediaType !== "application/pdf" && !mediaType.startsWith("image/")) {
    h["content-security-policy"] = "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'";
  }
  if (mediaType === "image/svg+xml") h["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  return h;
}

export function absPath(root: string, rel: string): string {
  const base = path.resolve(env.DATA_DIR, normalizeRelPath(root));
  const target = path.resolve(base, normalizeRelPath(stripWorkspacePrefix(rel)));
  if (target !== base && !target.startsWith(base + path.sep)) throw new Error("Pfad außerhalb des Arbeitsbereichs");
  return target;
}

export function sanitizeName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "datei";
  const clean = base.replace(/[^\p{L}\p{N}._ -]+/gu, "_").replace(/^\.+/, "").trim();
  return clean.slice(0, 160) || "datei";
}

export function toFileDTO(f: typeof files.$inferSelect): FileDTO {
  return {
    id: f.id,
    name: f.name,
    path: f.path,
    mediaType: f.mediaType,
    size: f.size,
    source: f.source,
    threadId: f.threadId,
    projectId: f.projectId,
    createdAt: f.createdAt.toISOString(),
  };
}

export async function storeUpload(opts: {
  userId: string;
  root: string;
  dir: string;
  name: string;
  data: Buffer;
  threadId: string | null;
  projectId: string | null;
}): Promise<FileDTO> {
  const name = sanitizeName(opts.name);
  let rel = normalizeRelPath(`${opts.dir}/${name}`);
  let target = absPath(opts.root, rel);
  let i = 1;
  while (await stat(target).then(() => true, () => false)) {
    const dot = name.lastIndexOf(".");
    const alt = dot > 0 ? `${name.slice(0, dot)} (${i})${name.slice(dot)}` : `${name} (${i})`;
    rel = normalizeRelPath(`${opts.dir}/${alt}`);
    target = absPath(opts.root, rel);
    i++;
  }
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, opts.data);
  const [row] = await db
    .insert(files)
    .values({
      userId: opts.userId,
      threadId: opts.threadId,
      projectId: opts.projectId,
      name: path.basename(rel),
      root: opts.root,
      path: rel,
      mediaType: mediaTypeFor(rel),
      size: opts.data.length,
      source: "upload",
    })
    .returning();
  if (!row) throw new Error("Datei konnte nicht gespeichert werden");
  return toFileDTO(row);
}

export async function registerAgentFile(opts: {
  userId: string;
  root: string;
  rel: string;
  threadId: string | null;
  projectId: string | null;
  size?: number;
}): Promise<FileDTO> {
  const rel = normalizeRelPath(stripWorkspacePrefix(opts.rel));
  let size = opts.size;
  if (size === undefined) size = (await stat(absPath(opts.root, rel)).catch(() => null))?.size ?? 0;
  const [existing] = await db
    .select()
    .from(files)
    .where(and(eq(files.userId, opts.userId), eq(files.root, opts.root), eq(files.path, rel)));
  if (existing) {
    const [updated] = await db.update(files).set({ size, threadId: opts.threadId ?? existing.threadId, createdAt: new Date() }).where(eq(files.id, existing.id)).returning();
    return toFileDTO(updated ?? existing);
  }
  const [row] = await db
    .insert(files)
    .values({
      userId: opts.userId,
      threadId: opts.threadId,
      projectId: opts.projectId,
      name: path.basename(rel),
      root: opts.root,
      path: rel,
      mediaType: mediaTypeFor(rel),
      size,
      source: "agent",
    })
    .returning();
  if (!row) throw new Error("Datei konnte nicht registriert werden");
  return toFileDTO(row);
}

export async function getFile(userId: string, fileId: string) {
  const [f] = await db.select().from(files).where(and(eq(files.id, fileId), eq(files.userId, userId)));
  return f ?? null;
}

export async function readFileBytes(root: string, rel: string): Promise<Buffer> {
  return readFile(absPath(root, rel));
}

export function fileStream(root: string, rel: string) {
  return createReadStream(absPath(root, rel));
}

export async function fileExists(root: string, rel: string): Promise<boolean> {
  return stat(absPath(root, rel)).then((s) => s.isFile(), () => false);
}

export async function removeWorkspace(root: string): Promise<void> {
  await rm(path.resolve(env.DATA_DIR, normalizeRelPath(root)), { recursive: true, force: true });
}
