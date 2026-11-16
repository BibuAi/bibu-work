import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { auditLog, userSettings } from "@bibu/db";
import { policyRules, resolveKey, type PolicyMap } from "@bibu/shared";
import { db } from "../db";
import { getAdminPolicy } from "./policy";
import { assertNotKilled } from "./killswitch";

export type InstallRule = "plugin.install" | "skill.install";

const labels: Record<InstallRule, string> = {
  "plugin.install": "Plugins installieren",
  "skill.install": "Skills installieren",
};

export async function installVerdict(userId: string, rule: InstallRule): Promise<"allow" | "ask" | "deny"> {
  const [us] = await db.select({ toolPolicy: userSettings.toolPolicy }).from(userSettings).where(eq(userSettings.userId, userId));
  const admin = await getAdminPolicy();
  return resolveKey(rule, { admin: admin.policy, user: (us?.toolPolicy ?? {}) as PolicyMap, thread: {}, approvedInThread: [] }, policyRules[rule].default);
}

export async function assertInstallAllowed(userId: string, rule: InstallRule, confirmed: boolean, input: Record<string, unknown>): Promise<void> {
  await assertNotKilled(userId);
  const verdict = await installVerdict(userId, rule);
  if (verdict === "deny") throw new HTTPException(403, { message: `${labels[rule]} ist durch die Richtlinie verboten` });
  if (verdict === "ask" && !confirmed) throw new HTTPException(428, { message: "Bitte die Installation ausdrücklich bestätigen" });
  await db.insert(auditLog).values({ userId, tool: rule.replace(".", "_"), category: "policy", permissionMode: "-", decision: verdict === "ask" ? "confirmed" : "allow", status: "ok", input });
}
