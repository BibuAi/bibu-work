import { and, eq, isNull } from "drizzle-orm";
import { approvals, threads, userSettings } from "@bibu/db";
import { PolicyMap, type PolicyLayers } from "@bibu/shared";
import { db } from "../db";
import { setRaw, getRawSetting } from "./settings";

export type AdminPolicy = { policy: PolicyMap; approvalTimeoutMinutes: number };

export async function getAdminPolicy(): Promise<AdminPolicy> {
  const raw = (await getRawSetting<Partial<AdminPolicy>>("policy")) ?? {};
  const parsed = PolicyMap.safeParse(raw.policy ?? {});
  return { policy: parsed.success ? parsed.data : {}, approvalTimeoutMinutes: raw.approvalTimeoutMinutes ?? 30 };
}

export async function saveAdminPolicy(next: AdminPolicy): Promise<void> {
  await setRaw("policy", next);
}

export async function policyLayers(userId: string, threadId: string): Promise<PolicyLayers> {
  const [admin, [us], [t]] = await Promise.all([
    getAdminPolicy(),
    db.select({ toolPolicy: userSettings.toolPolicy }).from(userSettings).where(eq(userSettings.userId, userId)),
    db.select({ toolPolicy: threads.toolPolicy, approvedRules: threads.approvedRules }).from(threads).where(eq(threads.id, threadId)),
  ]);
  return {
    admin: admin.policy,
    user: (us?.toolPolicy ?? {}) as PolicyMap,
    thread: (t?.toolPolicy ?? {}) as PolicyMap,
    approvedInThread: t?.approvedRules ?? [],
  };
}

export async function consumeApproval(threadId: string, toolCallId: string): Promise<string | null> {
  const [a] = await db
    .update(approvals)
    .set({ consumedAt: new Date() })
    .where(and(eq(approvals.threadId, threadId), eq(approvals.toolCallId, toolCallId), eq(approvals.status, "approved"), isNull(approvals.consumedAt)))
    .returning();
  return a?.id ?? null;
}
