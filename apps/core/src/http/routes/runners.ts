import { randomBytes } from "node:crypto";
import { and, eq, isNotNull, sql as dsql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { auditLog, runners, threads } from "@bibu/db";
import { CreateRunnerInput, UpdateRunnerInput } from "@bibu/shared";
import { sysDb } from "../../db";
import { body, notFound, requireAdmin, router } from "../context";
import { hashRunnerToken, newRunnerToken, runnerHub } from "../../runner/hub";

export const runnerAdminRoutes = router();
runnerAdminRoutes.use("/runners/*", requireAdmin);
runnerAdminRoutes.use("/runners", requireAdmin);

function slug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `${base || "runner"}-${randomBytes(3).toString("hex")}`;
}

async function audit(userId: string, tool: string, input: Record<string, unknown>): Promise<void> {
  await sysDb.insert(auditLog).values({ userId, tool, category: "admin", permissionMode: "-", decision: "admin", status: "ok", input });
}

runnerAdminRoutes.get("/runners", async (c) => {
  const rows = await sysDb.select().from(runners).orderBy(runners.name);
  const counts = await sysDb
    .select({ runnerId: threads.runnerId, n: dsql<number>`count(*)::int` })
    .from(threads)
    .where(isNotNull(threads.runnerId))
    .groupBy(threads.runnerId);
  const live = await Promise.all(runnerHub.list().map(async (r) => ({ id: r.info.id, boxes: await r.listBoxes().catch(() => []) })));
  return c.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      labels: r.labels,
      reportedLabels: r.reportedLabels,
      capabilities: r.capabilities,
      version: r.version,
      managed: r.managed,
      blocked: r.blocked,
      hasToken: Boolean(r.tokenHash),
      address: r.address,
      connected: Boolean(runnerHub.get(r.id)),
      load: runnerHub.load(r.id),
      threads: counts.find((x) => x.runnerId === r.id)?.n ?? 0,
      lastSeenAt: r.lastSeenAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      boxes: live.find((l) => l.id === r.id)?.boxes ?? [],
    })),
  );
});

runnerAdminRoutes.post("/runners", async (c) => {
  const u = c.get("user");
  const input = await body(c, CreateRunnerInput);
  const token = newRunnerToken();
  const id = slug(input.name);
  await sysDb.insert(runners).values({ id, name: input.name, labels: [...new Set(input.labels)], managed: true, tokenHash: hashRunnerToken(token), connected: false });
  await audit(u.id, "runner_create", { id, name: input.name, labels: input.labels });
  return c.json({ id, token }, 201);
});

runnerAdminRoutes.post("/runners/:id/token", async (c) => {
  const u = c.get("user");
  const id = c.req.param("id");
  const token = newRunnerToken();
  const [row] = await sysDb.update(runners).set({ tokenHash: hashRunnerToken(token), managed: true }).where(eq(runners.id, id)).returning();
  if (!row) notFound("Runner");
  runnerHub.disconnect(id, "token rotated");
  await audit(u.id, "runner_token", { id });
  return c.json({ id, token });
});

runnerAdminRoutes.patch("/runners/:id", async (c) => {
  const u = c.get("user");
  const id = c.req.param("id");
  const input = await body(c, UpdateRunnerInput);
  const [row] = await sysDb
    .update(runners)
    .set({ ...(input.name ? { name: input.name } : {}), ...(input.labels ? { labels: [...new Set(input.labels)] } : {}), ...(input.blocked !== undefined ? { blocked: input.blocked } : {}) })
    .where(eq(runners.id, id))
    .returning();
  if (!row) notFound("Runner");
  if (input.blocked || input.labels) runnerHub.disconnect(id, input.blocked ? "blocked" : "labels changed");
  await audit(u.id, input.blocked ? "runner_block" : "runner_update", { id, ...input });
  return c.json({ ok: true });
});

runnerAdminRoutes.delete("/runners/:id", async (c) => {
  const u = c.get("user");
  const id = c.req.param("id");
  const [row] = await sysDb.select().from(runners).where(eq(runners.id, id));
  if (!row) notFound("Runner");
  if (runnerHub.get(id) && !row.blocked) throw new HTTPException(409, { message: "Sperre den Runner, bevor du ihn entfernst" });
  const [bound] = await sysDb.select({ n: dsql<number>`count(*)::int` }).from(threads).where(and(eq(threads.runnerId, id)));
  runnerHub.disconnect(id, "removed");
  await sysDb.delete(runners).where(eq(runners.id, id));
  await audit(u.id, "runner_delete", { id, boundThreads: bound?.n ?? 0 });
  return c.json({ ok: true, boundThreads: bound?.n ?? 0 });
});
