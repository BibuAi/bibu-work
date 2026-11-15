import { and, desc, eq } from "drizzle-orm";
import { files, projects, threads } from "@bibu/db";
import { ProjectInput, UpdateProjectInput, projectWorkspace } from "@bibu/shared";
import { db } from "../../db";
import { bus } from "../../bus";
import { body, notFound, router, bad } from "../context";
import { projectDTO } from "../../services/dto";
import { storeUpload, removeWorkspace, toFileDTO } from "../../services/files";
import { env } from "../../env";
import { listWorkspace, serveWorkspaceFile } from "./threads";
import { runnerHub } from "../../runner/hub";
import { mkdir } from "node:fs/promises";
import path from "node:path";

export const projectRoutes = router();

async function own(userId: string, id: string) {
  const [p] = await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.userId, userId)));
  return p ?? null;
}

projectRoutes.get("/", async (c) => {
  const rows = await db.select().from(projects).where(eq(projects.userId, c.get("user").id)).orderBy(desc(projects.createdAt));
  return c.json(rows.map(projectDTO));
});

projectRoutes.post("/", async (c) => {
  const u = c.get("user");
  const input = await body(c, ProjectInput);
  const [p] = await db.insert(projects).values({ userId: u.id, name: input.name, instructions: input.instructions }).returning();
  if (!p) throw new Error("Projekt konnte nicht angelegt werden");
  await mkdir(path.resolve(env.DATA_DIR, projectWorkspace(u.id, p.id)), { recursive: true });
  bus.user(u.id, { type: "projects.changed" });
  return c.json(projectDTO(p), 201);
});

projectRoutes.patch("/:id", async (c) => {
  const u = c.get("user");
  const input = await body(c, UpdateProjectInput);
  const [p] = await db
    .update(projects)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(projects.id, c.req.param("id")), eq(projects.userId, u.id)))
    .returning();
  if (!p) notFound("Projekt");
  bus.user(u.id, { type: "projects.changed" });
  return c.json(projectDTO(p));
});

projectRoutes.delete("/:id", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  const affected = await db.select().from(threads).where(and(eq(threads.projectId, p.id), eq(threads.userId, u.id)));
  for (const t of affected) if (t.runnerId) await runnerHub.get(t.runnerId)?.stopBox(t.id).catch(() => undefined);
  await db.delete(files).where(and(eq(files.userId, u.id), eq(files.projectId, p.id)));
  await db.delete(projects).where(eq(projects.id, p.id));
  if (c.req.query("keepFiles") !== "1") await removeWorkspace(projectWorkspace(u.id, p.id));
  bus.user(u.id, { type: "projects.changed" });
  return c.json({ ok: true });
});

projectRoutes.get("/:id/files", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  return c.json(await listWorkspace(projectWorkspace(u.id, p.id)));
});

projectRoutes.get("/:id/files/content", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  return serveWorkspaceFile(projectWorkspace(u.id, p.id), c.req.query("path") ?? "", c.req.query("download") === "1");
});

projectRoutes.post("/:id/files", async (c) => {
  const u = c.get("user");
  const p = await own(u.id, c.req.param("id"));
  if (!p) notFound("Projekt");
  const form = await c.req.formData();
  const dir = String(form.get("dir") ?? "");
  const out = [];
  for (const entry of form.getAll("file")) {
    if (typeof entry === "string") continue;
    if (entry.size > env.MAX_UPLOAD_MB * 1024 * 1024) bad(`${entry.name} ist größer als ${env.MAX_UPLOAD_MB} MB`);
    out.push(
      await storeUpload({ userId: u.id, root: projectWorkspace(u.id, p.id), dir, name: entry.name, data: Buffer.from(await entry.arrayBuffer()), threadId: null, projectId: p.id }),
    );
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
