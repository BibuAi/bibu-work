import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { threads, userSettings, user } from "@bibu/db";
import { AdminPolicyInput, ApprovalDecisionInput, KillSwitchInput, PolicyUpdateInput, policyRules, ruleKeys } from "@bibu/shared";
import { db, sysDb } from "../../db";
import { body, notFound, router, bad, requireAdmin } from "../context";
import { approvalDTO, ApprovalStateError, decideApproval, pendingApprovals } from "../../services/approvals";
import { getAdminPolicy, saveAdminPolicy } from "../../services/policy";
import { activateKillSwitch, killState, listKillSwitches, ownKillSwitch, releaseKillSwitch } from "../../services/killswitch";
import { getThread } from "../../agent/threads";
import { ensureUserSettings } from "../../services/settings";
import { getEgressSettings } from "../../services/egress";

export const safetyRoutes = router();

safetyRoutes.get("/policy/rules", (c) => c.json(ruleKeys.map((k) => ({ key: k, label: policyRules[k].label, default: policyRules[k].default }))));

safetyRoutes.get("/policy", async (c) => {
  const u = c.get("user");
  const [row] = await db.select({ toolPolicy: userSettings.toolPolicy }).from(userSettings).where(eq(userSettings.userId, u.id));
  const admin = await getAdminPolicy();
  return c.json({ user: row?.toolPolicy ?? {}, admin: admin.policy, approvalTimeoutMinutes: admin.approvalTimeoutMinutes });
});

safetyRoutes.put("/policy", async (c) => {
  const u = c.get("user");
  const { policy } = await body(c, PolicyUpdateInput);
  await ensureUserSettings(u.id);
  await db.update(userSettings).set({ toolPolicy: policy, updatedAt: new Date() }).where(eq(userSettings.userId, u.id));
  return c.json({ ok: true });
});

safetyRoutes.get("/threads/:id/policy", async (c) => {
  const t = await getThread(c.get("user").id, c.req.param("id"));
  if (!t) notFound("Thread");
  return c.json({ policy: t.toolPolicy, approved: t.approvedRules, network: t.networkMode, defaultNetwork: (await getEgressSettings()).defaultMode });
});

safetyRoutes.put("/threads/:id/policy", async (c) => {
  const u = c.get("user");
  const { policy } = await body(c, PolicyUpdateInput);
  const [t] = await db.update(threads).set({ toolPolicy: policy }).where(and(eq(threads.id, c.req.param("id")), eq(threads.userId, u.id))).returning();
  if (!t) notFound("Thread");
  return c.json({ ok: true });
});

safetyRoutes.delete("/threads/:id/approved/:key", async (c) => {
  const u = c.get("user");
  const t = await getThread(u.id, c.req.param("id"));
  if (!t) notFound("Thread");
  const key = decodeURIComponent(c.req.param("key"));
  await db.update(threads).set({ approvedRules: t.approvedRules.filter((k) => k !== key) }).where(eq(threads.id, t.id));
  return c.json({ ok: true });
});

safetyRoutes.get("/threads/:id/approvals", async (c) => {
  const t = await getThread(c.get("user").id, c.req.param("id"));
  if (!t) notFound("Thread");
  return c.json((await pendingApprovals(t.id)).map(approvalDTO));
});

safetyRoutes.post("/approvals/:id", async (c) => {
  const { decision } = await body(c, ApprovalDecisionInput);
  try {
    return c.json(approvalDTO(await decideApproval(c.get("user").id, c.req.param("id"), decision)));
  } catch (err) {
    if (err instanceof ApprovalStateError) throw new HTTPException(409, { message: err.message });
    throw err;
  }
});

safetyRoutes.get("/kill-switch", async (c) => {
  const u = c.get("user");
  const state = await killState(u.id);
  const own = await ownKillSwitch(u.id);
  return c.json({ ...state, ownId: own && own.createdByRole === "user" ? own.id : null });
});

safetyRoutes.post("/kill-switch", async (c) => {
  const u = c.get("user");
  const input = await body(c, KillSwitchInput.pick({ reason: true }));
  const r = await activateKillSwitch({ scope: "user", targetUserId: u.id, reason: input.reason, by: { id: u.id, role: "user" } });
  return c.json({ id: r.killSwitch?.id, jobs: r.jobs, boxes: r.boxes });
});

safetyRoutes.delete("/kill-switch/:id", async (c) => {
  const u = c.get("user");
  if (!(await releaseKillSwitch(c.req.param("id"), { id: u.id, role: u.role }))) throw new HTTPException(403, { message: "Diesen Kill Switch kann nur der Admin aufheben" });
  return c.json({ ok: true });
});

export const adminSafetyRoutes = router();
adminSafetyRoutes.use("*", requireAdmin);

adminSafetyRoutes.get("/policy", async (c) => c.json(await getAdminPolicy()));

adminSafetyRoutes.patch("/policy", async (c) => {
  const input = await body(c, AdminPolicyInput);
  const cur = await getAdminPolicy();
  await saveAdminPolicy({ policy: input.policy ?? cur.policy, approvalTimeoutMinutes: input.approvalTimeoutMinutes ?? cur.approvalTimeoutMinutes });
  return c.json({ ok: true });
});

adminSafetyRoutes.get("/kill-switches", async (c) => {
  const rows = await listKillSwitches();
  const users = await sysDb.select({ id: user.id, name: user.name }).from(user);
  return c.json(
    rows.map((r) => ({
      id: r.id,
      scope: r.scope,
      targetUserId: r.targetUserId,
      targetName: users.find((u) => u.id === r.targetUserId)?.name ?? null,
      reason: r.reason,
      createdByRole: r.createdByRole,
      createdAt: r.createdAt.toISOString(),
    })),
  );
});

adminSafetyRoutes.post("/kill-switches", async (c) => {
  const u = c.get("user");
  const input = await body(c, KillSwitchInput);
  if (input.scope === "user" && !input.userId) bad("userId fehlt");
  const r = await activateKillSwitch({ scope: input.scope, targetUserId: input.userId ?? null, reason: input.reason, by: { id: u.id, role: "admin" } });
  return c.json({ id: r.killSwitch?.id, jobs: r.jobs, boxes: r.boxes });
});

adminSafetyRoutes.delete("/kill-switches/:id", async (c) => {
  const u = c.get("user");
  if (!(await releaseKillSwitch(c.req.param("id"), { id: u.id, role: "admin" }))) notFound("Kill Switch");
  return c.json({ ok: true });
});
