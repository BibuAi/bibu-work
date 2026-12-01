import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { streamSSE } from "hono/streaming";
import { HTTPException } from "hono/http-exception";
import { auditLog, files, jobCheckpoints, jobs, messages, projects, terminalLog, threads } from "@bibu/db";
import { approvalDTO, pendingApprovals } from "../../services/approvals";
import { BrowserInput, CreateThreadInput, JobControlInput, QueueEditInput, SendMessageInput, ThreadBotsInput, ThreadOrderInput, UpdateThreadInput, modeAllows, workspaceFor, type ThreadEvent } from "@bibu/shared";
import { createChat, dmFor, ensureDefaultBot, getBot, getBots } from "../../services/bots";
import { db } from "../../db";
import { bus } from "../../bus";
import { body, notFound, router, bad } from "../context";
import { checkpointDTO, jobDTO, messageDTO, threadDTO } from "../../services/dto";
import { activeJobs, BudgetBlockedError, cancelJob, editQueued, pauseJob, resumeJob, submitUserMessage } from "../../agent/jobs";
import { getThread, threadHistory } from "../../agent/threads";
import { compactIfNeeded } from "../../agent/compact";
import { runModelStep } from "../../agent/step";
import { recordUsage } from "../../agent/usage";
import { resolveModel } from "../../models/registry";
import { assertScreenAllowed, screenSession, stopScreenSession } from "../../services/screen";
import { runnerHub } from "../../runner/hub";
import { browserInput, browserShot, closeBrowserSession } from "../../services/browser";
import { storeUpload, toFileDTO, mediaTypeFor, fileHeaders, registerAgentFile } from "../../services/files";
import { storeForThread, type WorkspaceStore } from "../../services/store";
import { NoRunnerError, stopBotBox } from "../../services/workspace";
import { toggleReaction } from "../../services/reactions";
import { log } from "../../log";
import { z } from "zod";
import { markdownToDocx } from "../../services/docx";
import { env } from "../../env";
import path from "node:path";
import { normalizeRelPath } from "@bibu/shared";

export const threadRoutes = router();

threadRoutes.get("/", async (c) => {
  const u = c.get("user");
  await ensureDefaultBot(u.id);
  const rows = await db.select().from(threads).where(eq(threads.userId, u.id)).orderBy(desc(threads.lastActivityAt));
  return c.json(rows.map(threadDTO));
});

threadRoutes.post("/", async (c) => {
  const u = c.get("user");
  const input = await body(c, CreateThreadInput);
  const bot = input.projectId ? await getBot(u.id, input.projectId) : await ensureDefaultBot(u.id);
  if (!bot) notFound("Bot");
  if (input.permissionMode === "screen") await assertScreenAllowed(u.id);
  if (input.kind === "dm") return c.json(threadDTO(await dmFor(u.id, bot)), 201);
  const t = await createChat({
    userId: u.id,
    bot,
    kind: "chat",
    title: input.title,
    topic: input.topic,
    extraBotIds: input.botIds,
    permissionMode: input.permissionMode,
    provider: input.provider ?? null,
    model: input.model ?? null,
  });
  return c.json(threadDTO(t), 201);
});

threadRoutes.put("/:id/bots", async (c) => {
  const u = c.get("user");
  const { botIds } = await body(c, ThreadBotsInput);
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  if (t.kind === "dm") bad("Ein privater Chat gehört genau einem Bot. Leg für mehrere Bots einen Chat an.");
  const found = await getBots(u.id, botIds);
  const ids = [...new Set([...(t.projectId ? [t.projectId] : []), ...found.map((b) => b.id)])];
  const [updated] = await db
    .update(threads)
    .set({ botIds: ids, turnQueue: t.turnQueue.filter((id) => ids.includes(id)), updatedAt: new Date() })
    .where(and(eq(threads.id, t.id), eq(threads.userId, u.id)))
    .returning();
  if (!updated) notFound("Thread");
  bus.thread(t.id, { type: "thread.updated", thread: threadDTO(updated) });
  bus.user(u.id, { type: "thread.updated", thread: threadDTO(updated) });
  return c.json(threadDTO(updated));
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
  const running = await activeJobs(t.id);
  return c.json({
    thread: threadDTO(t),
    messages: msgs.map(messageDTO),
    job: latest ? jobDTO(latest) : null,
    jobs: running.map(jobDTO),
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
  if (input.projectId === null) bad("Jeder Chat gehört zu einem Bot.");
  if (input.projectId) {
    const [p] = await db.select().from(projects).where(and(eq(projects.id, input.projectId), eq(projects.userId, u.id)));
    if (!p) notFound("Bot");
    if (t.kind === "dm" && input.projectId !== t.projectId) bad("Ein privater Chat bleibt bei seinem Bot.");
  }
  if (input.permissionMode === "screen") await assertScreenAllowed(u.id);
  if (input.permissionMode && !modeAllows(t.permissionMode, input.permissionMode)) {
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
  const [updated] = await db
    .update(threads)
    .set({
      ...input,
      projectId: input.projectId ?? undefined,
      ...(projectChanged && input.projectId ? { runnerId: null, botIds: [input.projectId, ...t.botIds.filter((id) => id !== input.projectId && id !== t.projectId)] } : {}),
      updatedAt: new Date(),
    })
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
  for (const j of await activeJobs(t.id)) await cancelJob(u.id, j.id).catch(() => undefined);
  await closeBrowserSession(t.id);
  await db.delete(threads).where(and(eq(threads.id, t.id), eq(threads.userId, u.id)));
  if (!t.projectId) {
    await db.delete(files).where(and(eq(files.userId, u.id), eq(files.threadId, t.id)));
    if (t.runnerId) await storeForThread(u.id, t.id, workspaceFor(u.id, t)).then((s) => s.removeAll()).catch((err: unknown) => log.warn({ err, threadId: t.id }, "Arbeitsbereich konnte nicht entfernt werden"));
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

/** A quick side question to the chat's Bot: no tools, nothing is stored in the chat. */
threadRoutes.post("/:id/ask", async (c) => {
  const u = c.get("user");
  const thread = await getThread(u.id, c.req.param("id"));
  if (!thread) notFound("Thread");
  const { question, botId } = await body(c, z.object({ question: z.string().trim().min(1).max(4000), botId: z.string().optional() }));
  const bot = (botId ? await getBot(u.id, botId) : null) ?? (thread.projectId ? await getBot(u.id, thread.projectId) : null);
  const resolved = await resolveModel(u.id, `ask-${thread.id}`, bot?.provider ? { provider: bot.provider, model: bot.model } : { provider: thread.provider, model: thread.model });
  const bots = await getBots(u.id, thread.botIds);
  const names = new Map(bots.map((b) => [b.id, b.name]));
  const recent = (await threadHistory(thread.id))
    .filter((r) => (r.kind === "chat" && r.role === "user") || r.kind === "say" || r.kind === "summary")
    .slice(-30)
    .map((r) => {
      const who = r.kind === "summary" ? "Zusammenfassung" : r.role === "user" ? u.name : (names.get(r.botId ?? "") ?? "Bot");
      return `${who}: ${r.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim().slice(0, 1500)}`;
    });
  const step = await runModelStep({
    model: resolved.model,
    prompt: [
      {
        role: "system",
        content: [
          `Du bist ${bot?.name ?? "Bibu"}${bot?.label ? ` (${bot.label})` : ""}. ${u.name} stellt dir eine kurze Nebenfrage zum Chat unten. Die Frage und deine Antwort erscheinen nicht im Chat.`,
          "Antworte knapp und direkt, ohne Werkzeuge. Wenn du etwas nicht aus dem Chat oder deinem Wissen beantworten kannst, sag das.",
          `Der Chat bisher:\n${recent.join("\n").slice(-30_000) || "(leer)"}`,
        ].join("\n\n"),
      },
      { role: "user", content: [{ type: "text", text: question }] },
    ],
    tools: null,
    signal: AbortSignal.timeout(90_000),
    maxOutputTokens: 1500,
    onText: () => undefined,
    onReasoning: () => undefined,
    onPartsChanged: () => undefined,
  });
  await recordUsage({ userId: u.id, threadId: thread.id, jobId: null, projectId: bot?.id ?? thread.projectId, provider: resolved.provider, model: resolved.modelId, usage: step.usage }).catch(() => undefined);
  const answer = step.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();
  if (step.error && !answer) throw new HTTPException(502, { message: step.error });
  return c.json({ answer, bot: bot?.name ?? null });
});

/** Taking over the browser of a chat: a picture of the page, and the user's clicks and keys. */
threadRoutes.get("/:id/browser/shot", async (c) => {
  const thread = await getThread(c.get("user").id, c.req.param("id"));
  if (!thread) notFound("Thread");
  const shot = await browserShot(thread.id);
  if (!shot) throw new HTTPException(404, { message: "Gerade ist kein Browser offen." });
  return c.json(shot);
});
threadRoutes.post("/:id/browser/input", async (c) => {
  const thread = await getThread(c.get("user").id, c.req.param("id"));
  if (!thread) notFound("Thread");
  const input = await body(c, BrowserInput);
  if (!(await browserInput(thread.id, input))) throw new HTTPException(404, { message: "Gerade ist kein Browser offen." });
  return c.json({ ok: true });
});

/** Summarize the chat now: the model then only sees the summary and the newest messages. */
threadRoutes.post("/:id/compact", async (c) => {
  const u = c.get("user");
  const thread = await getThread(u.id, c.req.param("id"));
  if (!thread) notFound("Thread");
  if ((await activeJobs(thread.id)).length) throw new HTTPException(409, { message: "Erst wenn kein Bot mehr arbeitet." });
  const resolved = await resolveModel(u.id, `compact-${thread.id}`, { provider: thread.provider, model: thread.model });
  const bots = await getBots(u.id, thread.botIds);
  const rows = await threadHistory(thread.id);
  const res = await compactIfNeeded({
    userId: u.id,
    threadId: thread.id,
    jobId: null,
    rows,
    model: resolved.model,
    modelId: resolved.modelId,
    userName: u.name,
    botNames: new Map(bots.map((b) => [b.id, b.name])),
    signal: AbortSignal.timeout(180_000),
    force: true,
  });
  if (res?.usage) await recordUsage({ userId: u.id, threadId: thread.id, jobId: null, projectId: thread.projectId, provider: resolved.provider, model: resolved.modelId, usage: res.usage });
  return c.json({ ok: Boolean(res) });
});

/** A message waiting for a working Bot: change it, send it right away, or take it back. */
threadRoutes.patch("/:id/queue/:mid", async (c) => {
  const u = c.get("user");
  const input = await body(c, QueueEditInput.partial().extend({ now: z.boolean().optional() }));
  const ok = await editQueued(u.id, c.req.param("id"), c.req.param("mid"), { text: input.text, now: input.now });
  if (!ok) throw new HTTPException(409, { message: "Die Nachricht wurde schon gelesen." });
  return c.json({ ok: true });
});
threadRoutes.delete("/:id/queue/:mid", async (c) => {
  const ok = await editQueued(c.get("user").id, c.req.param("id"), c.req.param("mid"), { remove: true });
  if (!ok) throw new HTTPException(409, { message: "Die Nachricht wurde schon gelesen." });
  return c.json({ ok: true });
});

threadRoutes.post("/:id/messages/:mid/react", async (c) => {
  const u = c.get("user");
  const { emoji } = await body(c, z.object({ emoji: z.string().trim().min(1).max(16) }));
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const reactions = await toggleReaction({ userId: u.id, threadId: t.id, messageId: c.req.param("mid"), emoji, by: "user" });
  if (!reactions) notFound("Nachricht");
  return c.json({ reactions });
});

threadRoutes.post("/:id/job", async (c) => {
  const u = c.get("user");
  const { action } = await body(c, JobControlInput);
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  // Several Bots can work at once: pause, resume or stop all of them.
  const all = await activeJobs(t.id);
  if (!all.length) bad("Kein aktiver Job");
  try {
    let last = all[0]!;
    for (const j of all) last = action === "pause" ? await pauseJob(u.id, j.id) : action === "resume" ? await resumeJob(u.id, j.id) : await cancelJob(u.id, j.id);
    return c.json(jobDTO(last));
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
  // The VM of the chat's home Bot.
  const bot = t.projectId ? await getBot(u.id, t.projectId) : null;
  const runner = runnerHub.get(bot?.runnerId ?? null);
  if (!runner || !bot) return c.json({ running: false, runner: null });
  const s = await runner.boxStatus(bot.id).catch(() => null);
  return c.json({ running: s?.running ?? false, lastUsedAt: s?.lastUsedAt ?? null, runner: { id: runner.info.id, name: runner.info.name, labels: runner.info.labels } });
});

threadRoutes.post("/:id/box/stop", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  if (t.projectId) await stopBotBox(u.id, t.projectId);
  return c.json({ ok: true });
});

threadRoutes.put("/order", async (c) => {
  const u = c.get("user");
  const { ids } = await body(c, ThreadOrderInput);
  const unique = [...new Set(ids)];
  const own = await db.select({ id: threads.id }).from(threads).where(and(eq(threads.userId, u.id), inArray(threads.id, unique)));
  if (own.length !== unique.length) notFound("Thread");
  await db.transaction(async (tx) => {
    for (const [i, id] of unique.entries()) await tx.update(threads).set({ sortOrder: i }).where(and(eq(threads.id, id), eq(threads.userId, u.id)));
  });
  const rows = await db.select().from(threads).where(and(eq(threads.userId, u.id), inArray(threads.id, unique)));
  for (const t of rows) bus.user(u.id, { type: "thread.updated", thread: threadDTO(t) });
  return c.json({ ok: true });
});

/** The console of the Bot's VM: the user runs a command there himself (the chat's home Bot, or a
 *  given Bot of the chat). Output streams like the Bot's own commands. */
threadRoutes.post("/:id/console", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const input = await body(c, z.object({ command: z.string().min(1).max(20_000), botId: z.string().optional() }));
  const botId = input.botId && t.botIds.includes(input.botId) ? input.botId : t.projectId;
  if (!botId) bad("Der Chat hat keinen Bot.");
  const { ensureBotBox } = await import("../../services/workspace");
  const { terminalWriter } = await import("../../tools/builtin/shell");
  const runner = await ensureBotBox(u.id, botId);
  const toolCallId = `console_${Date.now().toString(36)}`;
  const term = terminalWriter({
    userId: u.id,
    threadId: t.id,
    jobId: null,
    projectId: botId,
    botId,
    boxKey: botId,
    mode: "full",
    workspace: "",
    toolCallId,
    signal: AbortSignal.timeout(300_000),
    emit: (e) => bus.thread(t.id, e),
    runner: async () => runner,
    box: async () => runner,
  });
  term.write("cmd", `$ ${input.command}
`);
  try {
    const r = await runner.exec(botId, input.command, { timeoutSec: 300, onOutput: (stream, data) => term.write(stream, data) });
    term.write("cmd", `
[exit ${r.exitCode}${r.timedOut ? ", Zeitlimit" : ""} · ${(r.durationMs / 1000).toFixed(1)} s]
`);
    bus.thread(t.id, { type: "files.changed" });
    await db.insert(auditLog).values({ userId: u.id, threadId: t.id, tool: "console", category: "shell", permissionMode: "full", decision: "user", status: r.exitCode === 0 ? "ok" : "error", input: { command: input.command } });
    return c.json({ exitCode: r.exitCode });
  } finally {
    await term.close();
  }
});

threadRoutes.get("/:id/screen", async (c) => {
  const t = await getThread(c.get("user").id, c.req.param("id"));
  if (!t) notFound("Thread");
  return c.json(screenSession(t.id));
});

/** Shows the desktop of the home Bot's VM in the side panel (only for Bots with a screen). */
threadRoutes.post("/:id/screen/start", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  await assertScreenAllowed(u.id);
  const bot = t.projectId ? await getBot(u.id, t.projectId) : null;
  if (!bot?.screen) bad("Dieser Bot hat keinen Bildschirm. Schalte ihn in den Einstellungen des Bots ein.");
  const { ensureBotBox } = await import("../../services/workspace");
  const { startScreenSession } = await import("../../services/screen");
  const runner = await ensureBotBox(u.id, bot.id);
  return c.json(await startScreenSession({ userId: u.id, threadId: t.id, boxKey: bot.id, runner }));
});

threadRoutes.post("/:id/screen/stop", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const stopped = stopScreenSession(t.id, "vom Nutzer gestoppt");
  await db.insert(auditLog).values({ userId: u.id, threadId: t.id, tool: "screen_stop", category: "policy", permissionMode: t.permissionMode, decision: "user", status: "ok", input: { stopped } });
  return c.json({ stopped });
});

threadRoutes.post("/:id/uploads", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const form = await c.req.formData();
  const out = [];
  const store = await storeForThread(u.id, t.id, workspaceFor(u.id, t));
  for (const entry of form.getAll("file")) {
    if (typeof entry === "string") continue;
    if (entry.size > env.MAX_UPLOAD_MB * 1024 * 1024) bad(`${entry.name} ist größer als ${env.MAX_UPLOAD_MB} MB`);
    const data = Buffer.from(await entry.arrayBuffer());
    out.push(await storeUpload({ userId: u.id, store, dir: "uploads", name: entry.name, data, threadId: t.id, projectId: t.projectId }));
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
  const size = await (await storeForThread(u.id, t.id, root)).size(rel);
  if (size === null) notFound("Datei");
  return c.json(await registerAgentFile({ userId: u.id, root, rel, threadId: t.id, projectId: t.projectId, size }));
});

threadRoutes.get("/:id/workspace", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  return c.json(await listStore(() => storeForThread(u.id, t.id, workspaceFor(u.id, t))));
});

threadRoutes.get("/:id/workspace/file", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  return serveWorkspaceFile(await storeForThread(u.id, t.id, workspaceFor(u.id, t)), c.req.query("path") ?? "", c.req.query("download") === "1");
});

export async function listStore(store: () => Promise<WorkspaceStore>) {
  try {
    return await (await store()).list();
  } catch (err) {
    if (err instanceof NoRunnerError) return [];
    throw err;
  }
}

export async function serveWorkspaceFile(store: WorkspaceStore, rel: string, download: boolean): Promise<Response> {
  if (!rel) bad("path fehlt");
  const data = await store.read(rel).catch(() => null);
  if (!data) notFound("Datei");
  const name = path.basename(normalizeRelPath(rel));
  return new Response(new Uint8Array(data), { headers: fileHeaders(name, mediaTypeFor(name), data.length, download) });
}
