import { and, eq } from "drizzle-orm";
import { skills } from "@bibu/db";
import { SkillCustomInput, SkillGithubInput, SkillInstallInput, SkillUpdateInput } from "@bibu/shared";
import { db } from "../../db";
import { assertInstallAllowed } from "../../services/install-policy";
import { fetchGithubSkill, listSkills, parseGithubRef, refFromSkillsShId, saveSkill, searchSkills, skillDescriptions, skillDetail, skillDTO, SkillError } from "../../services/skills";
import { bad, body, notFound, router } from "../context";

export const skillRoutes = router();

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof SkillError) bad(err.message);
    throw err;
  }
}

skillRoutes.get("/", async (c) => c.json((await listSkills(c.get("user").id)).map(skillDTO)));

skillRoutes.get("/browse", async (c) => c.json(await guard(() => searchSkills(c.req.query("q") ?? ""))));

skillRoutes.post("/browse/descriptions", async (c) => {
  const raw = (await c.req.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(raw?.ids) ? raw.ids.filter((x): x is string => typeof x === "string" && x.length < 300) : [];
  return c.json(await skillDescriptions(ids));
});

skillRoutes.get("/browse/detail", async (c) => {
  const id = c.req.query("id") ?? "";
  if (!id) bad("id fehlt");
  return c.json(await guard(() => skillDetail(id)));
});

skillRoutes.post("/install", async (c) => {
  const u = c.get("user");
  const input = await body(c, SkillInstallInput);
  const ref = await guard(async () => refFromSkillsShId(input.id));
  await assertInstallAllowed(u.id, "skill.install", input.confirm, { source: "skills.sh", id: input.id });
  const row = await guard(async () => saveSkill(u.id, (await fetchGithubSkill(ref)).bundle, "skills.sh", input.id));
  return c.json(skillDTO(row), 201);
});

skillRoutes.post("/github", async (c) => {
  const u = c.get("user");
  const input = await body(c, SkillGithubInput);
  const ref = parseGithubRef(input.ref);
  if (!ref) bad("Unbekanntes Format. Erwartet owner/repo, owner/repo/skill oder einen github.com Link.");
  await assertInstallAllowed(u.id, "skill.install", input.confirm, { source: "github", ref: input.ref });
  const row = await guard(async () => saveSkill(u.id, (await fetchGithubSkill(ref)).bundle, "github", input.ref));
  return c.json(skillDTO(row), 201);
});

skillRoutes.post("/custom", async (c) => {
  const u = c.get("user");
  const input = await body(c, SkillCustomInput);
  const [exists] = await db.select({ id: skills.id }).from(skills).where(and(eq(skills.userId, u.id), eq(skills.name, input.name)));
  if (exists) bad(`Es gibt schon einen Skill „${input.name}“.`);
  const row = await guard(() => saveSkill(u.id, { ...input, files: [] }, "custom", null));
  return c.json(skillDTO(row), 201);
});

skillRoutes.get("/:id", async (c) => {
  const [row] = await db.select().from(skills).where(and(eq(skills.id, c.req.param("id")), eq(skills.userId, c.get("user").id)));
  if (!row) notFound("Skill");
  return c.json({ ...skillDTO(row), instructions: row.instructions });
});

skillRoutes.patch("/:id", async (c) => {
  const u = c.get("user");
  const input = await body(c, SkillUpdateInput);
  const [row] = await db.select().from(skills).where(and(eq(skills.id, c.req.param("id")), eq(skills.userId, u.id)));
  if (!row) notFound("Skill");
  if ((input.description !== undefined || input.instructions !== undefined) && row.source !== "custom") bad("Nur eigene Skills lassen sich bearbeiten. Installierte Skills aktualisierst du aus ihrer Quelle.");
  const patch: Partial<typeof skills.$inferInsert> = { updatedAt: new Date() };
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.description !== undefined) patch.description = input.description;
  if (input.instructions !== undefined) patch.instructions = input.instructions;
  const [u2] = await db.update(skills).set(patch).where(and(eq(skills.id, row.id), eq(skills.userId, u.id))).returning();
  if (!u2) notFound("Skill");
  return c.json(skillDTO(u2));
});

skillRoutes.post("/:id/refresh", async (c) => {
  const u = c.get("user");
  const [row] = await db.select().from(skills).where(and(eq(skills.id, c.req.param("id")), eq(skills.userId, u.id)));
  if (!row) notFound("Skill");
  if (row.source === "custom" || !row.sourceRef) bad("Eigene Skills haben keine Quelle zum Aktualisieren.");
  const sourceRef = row.sourceRef;
  const ref = row.source === "skills.sh" ? await guard(async () => refFromSkillsShId(sourceRef)) : parseGithubRef(sourceRef);
  if (!ref) bad("Die Quelle dieses Skills ist ungültig.");
  const updated = await guard(async () => saveSkill(u.id, (await fetchGithubSkill(ref, true)).bundle, row.source, sourceRef));
  return c.json(skillDTO(updated));
});

skillRoutes.delete("/:id", async (c) => {
  await db.delete(skills).where(and(eq(skills.id, c.req.param("id")), eq(skills.userId, c.get("user").id)));
  return c.json({ ok: true });
});
