import { and, desc, eq, ne } from "drizzle-orm";
import { files, projects, threads } from "@bibu/db";
import { BotInput, UpdateBotInput, projectWorkspace } from "@bibu/shared";
import { dmFor, listBots } from "../../services/bots";
import { threadDTO } from "../../services/dto";
import { db } from "../../db";
import { bus } from "../../bus";
import { body, notFound, router, bad } from "../context";
import { projectDTO } from "../../services/dto";
import { deleteBot } from "../../services/bot-delete";
import { storeUpload, toFileDTO } from "../../services/files";
import { storeForProject } from "../../services/store";
import { env } from "../../env";
import { listStore, serveWorkspaceFile } from "./threads";

export const projectRoutes = router();

async function own(userId: string, id: string) {
  const [p] = await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.userId, userId)));
  return p ?? null;
}

function changed(userId: string) {
  bus.user(userId, { type: "projects.changed" });
  bus.user(userId, { type: "bots.changed" });
}

projectRoutes.get("/", async (c) => {
  return c.json((await listBots(c.get("user").id)).map(projectDTO));
});

projectRoutes.post("/", async (c) => {
  const u = c.get("user");
  const input = await body(c, BotInput);
  const [p] = await db
    .insert(projects)
    .values({ userId: u.id, name: input.name, instructions: input.instructions, private: input.private, label: input.label, color: input.color, eyes: input.eyes, screen: input.screen })
    .returning();
  if (!p) throw new Error("Bot konnte nicht angelegt werden");
  changed(u.id);
  return c.json(projectDTO(p), 201);
});

projectRoutes.patch("/:id", async (c) => {
  const u = c.get("user");
  const input = await body(c, UpdateBotInput);
  const cur = await own(u.id, c.req.param("id"));
  if (!cur) notFound("Bot");
  if (input.primary) await db.update(projects).set({ primary: false }).where(and(eq(projects.userId, u.id), ne(projects.id, cur.id)));
  const [p] = await db
    .update(projects)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(projects.id, cur.id), eq(projects.userId, u.id)))
    .returning();
  if (!p) notFound("Bot");
  if (input.name && input.name !== cur.name) {
    const renamed = await db
      .update(threads)
      .set({ title: input.name })
      .where(and(eq(threads.userId, u.id), eq(threads.projectId, p.id), eq(threads.kind, "dm"), eq(threads.title, cur.name)))
      .returning();
    for (const t of renamed) bus.user(u.id, { type: "thread.updated", thread: threadDTO(t) });
  }
  changed(u.id);
  return c.json(projectDTO(p));
});

/** The private chat with the Bot. */
projectRoutes.post("/:id/dm", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Bot");
  return c.json(threadDTO(await dmFor(u.id, p)));
});

projectRoutes.delete("/:id", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Bot");
  if (p.primary) bad("Der Haupt-Bot lässt sich nicht löschen. Mach zuerst einen anderen Bot zum Haupt-Bot.");
  await deleteBot(u.id, p.id, c.req.query("keepFiles") === "1");
  return c.json({ ok: true });
});

projectRoutes.get("/:id/files", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  return c.json(await listStore(() => storeForProject(u.id, p.id, projectWorkspace(u.id, p.id))));
});

projectRoutes.get("/:id/files/content", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  return serveWorkspaceFile(await storeForProject(u.id, p.id, projectWorkspace(u.id, p.id)), c.req.query("path") ?? "", c.req.query("download") === "1");
});

projectRoutes.post("/:id/files", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  const form = await c.req.formData();
  const dir = String(form.get("dir") ?? "");
  const out = [];
  const store = await storeForProject(u.id, p.id, projectWorkspace(u.id, p.id));
  for (const entry of form.getAll("file")) {
    if (typeof entry === "string") continue;
    if (entry.size > env.MAX_UPLOAD_MB * 1024 * 1024) bad(`${entry.name} ist größer als ${env.MAX_UPLOAD_MB} MB`);
    out.push(await storeUpload({ userId: u.id, store, dir, name: entry.name, data: Buffer.from(await entry.arrayBuffer()), threadId: null, projectId: p.id }));
  }
  return c.json(out);
});

projectRoutes.get("/:id/uploads", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  const rows = await db.select().from(files).where(and(eq(files.userId, u.id), eq(files.projectId, p.id))).orderBy(desc(files.createdAt));
  return c.json(rows.map(toFileDTO));
});
