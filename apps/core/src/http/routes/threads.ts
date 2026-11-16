import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { streamSSE } from "hono/streaming";
import { HTTPException } from "hono/http-exception";
import { auditLog, files, jobCheckpoints, jobs, messages, projects, terminalLog, threads } from "@bibu/db";
import { approvalDTO, pendingApprovals } from "../../services/approvals";
import { CreateThreadInput, JobControlInput, SendMessageInput, UpdateThreadInput, workspaceFor, type ThreadEvent } from "@bibu/shared";
import { db } from "../../db";
import { bus } from "../../bus";
import { body, notFound, router, bad } from "../context";
import { checkpointDTO, jobDTO, messageDTO, threadDTO } from "../../services/dto";
import { activeJob, BudgetBlockedError, cancelJob, pauseJob, resumeJob, submitUserMessage } from "../../agent/jobs";
import { getThread } from "../../agent/threads";
import { getUserSettings } from "../../services/settings";
import { runnerHub } from "../../runner/hub";
import { closeBrowserSession } from "../../services/browser";
import { removeWorkspace, storeUpload, toFileDTO, absPath, mediaTypeFor, fileHeaders, fileExists, registerAgentFile } from "../../services/files";
import { z } from "zod";
import { markdownToDocx } from "../../services/docx";
import { env } from "../../env";
import { readdir, stat, readFile } from "node:fs/promises";
import path from "node:path";
import { normalizeRelPath } from "@bibu/shared";

export const threadRoutes = router();

threadRoutes.get("/", async (c) => {
  const u = c.get("user");
  const rows = await db.select().from(threads).where(eq(threads.userId, u.id)).orderBy(desc(threads.lastActivityAt));
  return c.json(rows.map(threadDTO));
});

threadRoutes.post("/", async (c) => {
  const u = c.get("user");
  const input = await body(c, CreateThreadInput);
  if (input.projectId) {
    const [p] = await db.select().from(projects).where(and(eq(projects.id, input.projectId), eq(projects.userId, u.id)));
    if (!p) notFound("Projekt");
  }
  const settings = await getUserSettings(u.id);
  const [t] = await db
    .insert(threads)
    .values({ userId: u.id, projectId: input.projectId ?? null, title: input.title || "Neuer Thread", permissionMode: input.permissionMode ?? settings.defaultPermissionMode, provider: input.provider ?? null, model: input.model ?? null })
    .returning();
  if (!t) throw new Error("Thread konnte nicht angelegt werden");
  bus.user(u.id, { type: "thread.updated", thread: threadDTO(t) });
  return c.json(threadDTO(t), 201);
});

threadRoutes.get("/:id", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const [msgs, job] = await Promise.all([
    db.select().from(messages).where(and(eq(messages.threadId, t.id), eq(messages.userId, u.id))).orderBy(asc(messages.createdAt)),
    db.select().from(jobs).where(and(eq(jobs.threadId, t.id), eq(jobs.userId, u.id))).orderBy(desc(jobs.createdAt)).limit(1),
  ]);
  const latest = job[0] ?? null;
  const cps = latest ? await db.select().from(jobCheckpoints).where(eq(jobCheckpoints.jobId, latest.id)).orderBy(asc(jobCheckpoints.step)) : [];
  const fileIds = msgs.flatMap((m) => m.parts.flatMap((p) => (p.type === "tool-call" ? (p.fileIds ?? []) : p.type === "file" ? [p.fileId] : [])));
  const fileRows = fileIds.length ? await db.select().from(files).where(and(eq(files.userId, u.id), inArray(files.id, fileIds))) : [];
  return c.json({
    thread: threadDTO(t),
    messages: msgs.map(messageDTO),
    job: latest ? jobDTO(latest) : null,
    checkpoints: cps.map(checkpointDTO),
    files: fileRows.map(toFileDTO),
    approvals: (await pendingApprovals(t.id)).map(approvalDTO),
  });
});

threadRoutes.patch("/:id", async (c) => {
  const u = c.get("user");
  const input = await body(c, UpdateThreadInput);
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  if (input.projectId) {
    const [p] = await db.select().from(projects).where(and(eq(projects.id, input.projectId), eq(projects.userId, u.id)));
    if (!p) notFound("Projekt");
  }
  const rankOf = { text: 0, browser: 1, full: 2 } as const;
  if (input.permissionMode && rankOf[input.permissionMode] > rankOf[t.permissionMode]) {
    await db.insert(auditLog).values({
      userId: u.id,
      threadId: t.id,
      tool: "mode_change",
      category: "policy",
      permissionMode: input.permissionMode,
      decision: "user",
      status: "ok",
      input: { from: t.permissionMode, to: input.permissionMode },
    });
  }
  if (input.networkMode !== undefined && input.networkMode !== t.networkMode) {
    await db.insert(auditLog).values({
      userId: u.id,
      threadId: t.id,
      tool: "network_change",
      category: "policy",
      permissionMode: t.permissionMode,
      decision: "user",
      status: "ok",
      input: { from: t.networkMode, to: input.networkMode },
    });
  }
  const projectChanged = input.projectId !== undefined && input.projectId !== t.projectId;
  if (projectChanged && t.runnerId) await runnerHub.get(t.runnerId)?.stopBox(t.id).catch(() => undefined);
  const [updated] = await db
    .update(threads)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(threads.id, t.id), eq(threads.userId, u.id)))
    .returning();
  if (!updated) notFound("Thread");
  bus.thread(t.id, { type: "thread.updated", thread: threadDTO(updated) });
  bus.user(u.id, { type: "thread.updated", thread: threadDTO(updated) });
  return c.json(threadDTO(updated));
});

threadRoutes.delete("/:id", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const j = await activeJob(t.id);
  if (j) await cancelJob(u.id, j.id).catch(() => undefined);
  if (t.runnerId) await runnerHub.get(t.runnerId)?.stopBox(t.id).catch(() => undefined);
  await closeBrowserSession(t.id);
  await db.delete(threads).where(and(eq(threads.id, t.id), eq(threads.userId, u.id)));
  if (!t.projectId) {
    await db.delete(files).where(and(eq(files.userId, u.id), eq(files.threadId, t.id)));
    await removeWorkspace(workspaceFor(u.id, t));
  }
  bus.user(u.id, { type: "thread.deleted", threadId: t.id });
  return c.json({ ok: true });
});

threadRoutes.post("/:id/messages", async (c) => {
  const u = c.get("user");
  const input = await body(c, SendMessageInput);
  try {
    const r = await submitUserMessage({ userId: u.id, threadId: c.req.param("id"), text: input.text, fileIds: input.fileIds });
    return c.json({ message: messageDTO(r.message), jobId: r.jobId, mode: r.mode });
  } catch (err) {
    if (err instanceof BudgetBlockedError) throw new HTTPException(402, { message: err.message });
    throw err;
  }
});

threadRoutes.post("/:id/job", async (c) => {
  const u = c.get("user");
  const { action } = await body(c, JobControlInput);
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const j = await activeJob(t.id);
  if (!j) bad("Kein aktiver Job");
  try {
    const r = action === "pause" ? await pauseJob(u.id, j.id) : action === "resume" ? await resumeJob(u.id, j.id) : await cancelJob(u.id, j.id);
    return c.json(jobDTO(r));
  } catch (err) {
    if (err instanceof BudgetBlockedError) throw new HTTPException(402, { message: err.message });
    throw err;
  }
});

threadRoutes.get("/:id/events", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  return streamSSE(c, async (stream) => {
    const queue: ThreadEvent[] = [];
    let wake: (() => void) | null = null;
    const off = bus.onThread(t.id, (e) => {
      queue.push(e);
      wake?.();
    });
    stream.onAbort(() => {
      off();
      wake?.();
    });
    await stream.writeSSE({ event: "ready", data: JSON.stringify({ threadId: t.id }) });
    let lastPing = Date.now();
    while (!stream.aborted) {
      if (!queue.length) {
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, 15_000);
        });
        wake = null;
      }
      while (queue.length) {
        const e = queue.shift();
        if (e) await stream.writeSSE({ event: "message", data: JSON.stringify(e) });
      }
      if (Date.now() - lastPing > 14_000) {
        lastPing = Date.now();
        await stream.writeSSE({ event: "ping", data: "{}" });
      }
    }
    off();
  });
});

threadRoutes.get("/:id/terminal", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const rows = await db
    .select()
    .from(terminalLog)
    .where(and(eq(terminalLog.threadId, t.id), eq(terminalLog.userId, u.id)))
    .orderBy(desc(terminalLog.createdAt))
    .limit(2000);
  return c.json(rows.reverse().map((r) => ({ toolCallId: r.toolCallId, stream: r.stream, data: r.data, at: r.createdAt.toISOString() })));
});

threadRoutes.get("/:id/box", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const runner = runnerHub.get(t.runnerId);
  if (!runner) return c.json({ running: false, runner: null });
  const s = await runner.boxStatus(t.id).catch(() => null);
  return c.json({ running: s?.running ?? false, lastUsedAt: s?.lastUsedAt ?? null, runner: { id: runner.info.id, name: runner.info.name, labels: runner.info.labels } });
});

threadRoutes.post("/:id/box/stop", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  await runnerHub.get(t.runnerId)?.stopBox(t.id);
  return c.json({ ok: true });
});

threadRoutes.post("/:id/uploads", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const form = await c.req.formData();
  const out = [];
  for (const entry of form.getAll("file")) {
    if (typeof entry === "string") continue;
    if (entry.size > env.MAX_UPLOAD_MB * 1024 * 1024) bad(`${entry.name} ist größer als ${env.MAX_UPLOAD_MB} MB`);
    const data = Buffer.from(await entry.arrayBuffer());
    out.push(await storeUpload({ userId: u.id, root: workspaceFor(u.id, t), dir: "uploads", name: entry.name, data, threadId: t.id, projectId: t.projectId }));
  }
  bus.thread(t.id, { type: "files.changed" });
  return c.json(out);
});

threadRoutes.post("/:id/export-docx", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const input = await body(c, z.object({ markdown: z.string().min(1).max(500_000), title: z.string().max(200).optional() }));
  const buf = await markdownToDocx(input.title, input.markdown);
  const name = `${(input.title || t.title).replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80) || "Antwort"}.docx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});

threadRoutes.post("/:id/attach", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const { path: rel } = await body(c, z.object({ path: z.string().min(1) }));
  const root = workspaceFor(u.id, t);
  if (!(await fileExists(root, rel))) notFound("Datei");
  return c.json(await registerAgentFile({ userId: u.id, root, rel, threadId: t.id, projectId: t.projectId }));
});

threadRoutes.get("/:id/workspace", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  return c.json(await listWorkspace(workspaceFor(u.id, t)));
});

threadRoutes.get("/:id/workspace/file", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  return serveWorkspaceFile(workspaceFor(u.id, t), c.req.query("path") ?? "", c.req.query("download") === "1");
});

export async function listWorkspace(root: string) {
  const base = path.resolve(env.DATA_DIR, normalizeRelPath(root));
  const entries: Array<{ name: string; path: string; type: "file" | "dir"; size: number; mtime: string }> = [];
  async function walk(dir: string, depth: number) {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    for (const n of names.sort((a, b) => a.localeCompare(b, "de"))) {
      if (n === ".bibu" || n === "node_modules" || n === ".git") continue;
      const full = path.join(dir, n);
      const st = await stat(full).catch(() => null);
      if (!st) continue;
      entries.push({ name: n, path: path.relative(base, full).split(path.sep).join("/"), type: st.isDirectory() ? "dir" : "file", size: st.size, mtime: st.mtime.toISOString() });
      if (st.isDirectory() && depth < 5 && entries.length < 2000) await walk(full, depth + 1);
    }
  }
  await walk(base, 0);
  return entries;
}

export async function serveWorkspaceFile(root: string, rel: string, download: boolean): Promise<Response> {
  if (!rel) bad("path fehlt");
  const file = absPath(root, rel);
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) notFound("Datei");
  const name = path.basename(file);
  return new Response(await readFile(file), { headers: fileHeaders(name, mediaTypeFor(name), st.size, download) });
}
