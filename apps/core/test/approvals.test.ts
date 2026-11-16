import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { approvals, auditLog, jobs, threads, user, userSettings } from "@bibu/db";
import { classifyShell } from "@bibu/shared";
import type { TestDb } from "../../../packages/db/test/helpers";
import { ADMIN_URL, bootCoreEnv } from "./boot";
import type { ToolContext, ToolDef } from "../src/tools/types";

type Mods = {
  db: typeof import("../src/db");
  exec: typeof import("../src/tools/execute");
  appr: typeof import("../src/services/approvals");
  kill: typeof import("../src/services/killswitch");
  jobsMod: typeof import("../src/agent/jobs");
};

let withUser: <T>(userId: string, fn: () => Promise<T>) => Promise<T>;

const A = "user-a";
const B = "user-b";

describe.skipIf(!ADMIN_URL)("Freigaben, Richtlinien und Kill Switch", () => {
  let t: TestDb;
  let m: Mods;
  const runs = { danger: 0, harmless: 0 };
  let tools: Map<string, ToolDef>;
  const ids: Record<string, { threadId: string; jobId: string; thread2: string }> = {};

  const ctxFor = (uid: string, threadId: string, toolCallId: string): ToolContext => ({
    userId: uid,
    threadId,
    jobId: ids[uid]?.jobId ?? null,
    projectId: null,
    mode: "full",
    workspace: `users/${uid}/threads/${threadId}`,
    toolCallId,
    signal: new AbortController().signal,
    emit: () => undefined,
    runner: async () => {
      throw new Error("kein Runner im Test");
    },
    box: async () => {
      throw new Error("keine Box im Test");
    },
  });

  const call = (uid: string, threadId: string, toolCallId: string, toolName: string, input: unknown) =>
    withUser(uid, () => m.exec.executeTool(ctxFor(uid, threadId, toolCallId), { toolCallId, toolName, input }, tools));

  beforeAll(async () => {
    t = await bootCoreEnv();
    m = {
      db: await import("../src/db"),
      exec: await import("../src/tools/execute"),
      appr: await import("../src/services/approvals"),
      kill: await import("../src/services/killswitch"),
      jobsMod: await import("../src/agent/jobs"),
    };
    withUser = m.db.withUser;
    const danger: ToolDef = {
      name: "shell",
      category: "shell",
      description: "",
      schema: z.object({ command: z.string() }),
      label: () => "",
      classify: (i) => classifyShell((i as { command: string }).command),
      execute: async () => {
        runs.danger++;
        return { output: "ausgeführt" };
      },
    };
    const harmless: ToolDef = {
      name: "list_files",
      category: "core",
      description: "",
      schema: z.object({}),
      label: () => "",
      execute: async () => {
        runs.harmless++;
        return { output: "ok" };
      },
    };
    tools = new Map([
      [danger.name, danger],
      [harmless.name, harmless],
    ]);
    await m.db.sysDb.insert(user).values([
      { id: A, name: "A", email: "a@example.com" },
      { id: B, name: "B", email: "b@example.com" },
    ]);
    for (const uid of [A, B]) {
      await withUser(uid, async () => {
        const [th] = await m.db.db.insert(threads).values({ userId: uid, title: "T", permissionMode: "full", status: "running" }).returning();
        const [th2] = await m.db.db.insert(threads).values({ userId: uid, title: "T2", permissionMode: "full" }).returning();
        const [j] = await m.db.db.insert(jobs).values({ userId: uid, threadId: th!.id, status: "running", title: "J" }).returning();
        await m.db.db.insert(userSettings).values({ userId: uid });
        ids[uid] = { threadId: th!.id, jobId: j!.id, thread2: th2!.id };
      });
    }
  });

  afterAll(async () => {
    await m?.db.appSql.end();
    await m?.db.sysSql.end();
    await t?.drop();
  });

  const pending = (uid: string) => withUser(uid, () => m.db.db.select().from(approvals).where(and(eq(approvals.userId, uid), eq(approvals.status, "pending"))).orderBy(desc(approvals.createdAt)));
  const lastAudit = (uid: string) => withUser(uid, async () => (await m.db.db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(1))[0]);

  it("ein kritischer Aufruf wird ohne Freigabe nicht ausgeführt", async () => {
    const r = await call(A, ids[A]!.threadId, "c1", "shell", { command: "rm -rf /workspace/akten" });
    expect(r.awaiting?.approvalId).toBeTruthy();
    expect(runs.danger).toBe(0);
    const open = await pending(A);
    expect(open.map((a) => a.toolCallId)).toContain("c1");
    expect(open[0]?.askKeys).toEqual(["shell.destructive"]);
    const audit = await lastAudit(A);
    expect(audit).toMatchObject({ tool: "shell", decision: "ask", status: "pending" });
  });

  it("eine Ablehnung führt den Aufruf nicht aus und gilt nicht weiter", async () => {
    const [a] = await pending(A);
    await withUser(A, () => m.appr.decideApproval(A, a!.id, "deny"));
    const again = await call(A, ids[A]!.threadId, "c1", "shell", { command: "rm -rf /workspace/akten" });
    expect(again.awaiting).toBeTruthy();
    expect(runs.danger).toBe(0);
    const audit = await withUser(A, () => m.db.db.select().from(auditLog).where(eq(auditLog.tool, "approval")));
    expect(audit.map((x) => x.decision)).toContain("denied");
  });

  it("eine Freigabe gilt genau für einen Aufruf", async () => {
    const first = await call(A, ids[A]!.threadId, "c2", "shell", { command: "rm -rf /workspace/tmp" });
    await withUser(A, () => m.appr.decideApproval(A, first.awaiting!.approvalId, "approve"));
    const run = await call(A, ids[A]!.threadId, "c2", "shell", { command: "rm -rf /workspace/tmp" });
    expect(run.output).toBe("ausgeführt");
    expect(runs.danger).toBe(1);
    const repeat = await call(A, ids[A]!.threadId, "c2", "shell", { command: "rm -rf /workspace/tmp" });
    expect(repeat.awaiting).toBeTruthy();
    expect(runs.danger).toBe(1);
  });

  it("Immer erlauben gilt nur in diesem Thread", async () => {
    const first = await call(A, ids[A]!.threadId, "c3", "shell", { command: "rm -rf a" });
    await withUser(A, () => m.appr.decideApproval(A, first.awaiting!.approvalId, "always"));
    await call(A, ids[A]!.threadId, "c3", "shell", { command: "rm -rf a" });
    await call(A, ids[A]!.threadId, "c4", "shell", { command: "rm -rf b" });
    expect(runs.danger).toBe(3);
    const other = await call(A, ids[A]!.thread2, "c5", "shell", { command: "rm -rf c" });
    expect(other.awaiting).toBeTruthy();
    expect(runs.danger).toBe(3);
  });

  it("verboten durch Richtlinie wird nie ausgeführt", async () => {
    await withUser(A, () => m.db.db.update(userSettings).set({ toolPolicy: { "shell.destructive": "deny" } }).where(eq(userSettings.userId, A)));
    const r = await call(A, ids[A]!.thread2, "c6", "shell", { command: "rm -rf x" });
    expect(r.isError).toBe(true);
    expect(r.output).toMatch(/verboten/);
    expect(runs.danger).toBe(3);
    await withUser(A, () => m.db.db.update(userSettings).set({ toolPolicy: {} }).where(eq(userSettings.userId, A)));
  });

  it("eine unbeantwortete Freigabe läuft als abgelehnt ab", async () => {
    const r = await call(A, ids[A]!.thread2, "c7", "shell", { command: "mkfs.ext4 /dev/sdz" });
    await withUser(A, () => m.db.db.update(approvals).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(approvals.id, r.awaiting!.approvalId)));
    expect(await m.appr.expireApprovals()).toBeGreaterThan(0);
    const [row] = await withUser(A, () => m.db.db.select().from(approvals).where(eq(approvals.id, r.awaiting!.approvalId)));
    expect(row?.status).toBe("expired");
    await expect(withUser(A, () => m.appr.decideApproval(A, r.awaiting!.approvalId, "approve"))).rejects.toThrow(/nicht mehr offen/);
    const again = await call(A, ids[A]!.thread2, "c7", "shell", { command: "mkfs.ext4 /dev/sdz" });
    expect(again.awaiting).toBeTruthy();
    expect(runs.danger).toBe(3);
  });

  it("Nutzer B kann Freigaben von A nicht entscheiden", async () => {
    const r = await call(A, ids[A]!.thread2, "c8", "shell", { command: "rm -rf y" });
    await expect(withUser(B, () => m.appr.decideApproval(B, r.awaiting!.approvalId, "approve"))).rejects.toThrow(/nicht gefunden/);
  });

  it("der Kill Switch eines Nutzers stoppt Jobs und blockiert jeden Werkzeugaufruf", async () => {
    const res = await m.kill.activateKillSwitch({ scope: "user", targetUserId: A, reason: "Test", by: { id: A, role: "user" } });
    const before = runs.harmless;
    const blocked = await call(A, ids[A]!.threadId, "k1", "list_files", {});
    expect(blocked.isError).toBe(true);
    expect(blocked.output).toMatch(/Kill Switch/);
    expect(runs.harmless).toBe(before);
    const [job] = await withUser(A, () => m.db.db.select().from(jobs).where(eq(jobs.id, ids[A]!.jobId)));
    expect(job?.status).toBe("cancelled");
    const [th] = await withUser(A, () => m.db.db.select().from(threads).where(eq(threads.id, ids[A]!.threadId)));
    expect(th?.status).toBe("idle");
    expect(await pending(A)).toEqual([]);
    await expect(withUser(A, () => m.jobsMod.submitUserMessage({ userId: A, threadId: ids[A]!.thread2, text: "weiter", fileIds: [] }))).rejects.toBeInstanceOf(m.kill.KillSwitchError);
    await expect(withUser(A, () => m.jobsMod.createJob({ userId: A, threadId: ids[A]!.thread2, kind: "chat", title: "x" }))).rejects.toBeInstanceOf(m.kill.KillSwitchError);
    const fine = await call(B, ids[B]!.threadId, "k2", "list_files", {});
    expect(fine.output).toBe("ok");
    expect(await m.kill.releaseKillSwitch(res.killSwitch!.id, { id: A, role: "user" })).toBe(true);
    const after = await call(A, ids[A]!.threadId, "k3", "list_files", {});
    expect(after.output).toBe("ok");
  });

  it("der globale Kill Switch stoppt alle Nutzer und nur der Admin hebt ihn auf", async () => {
    const res = await m.kill.activateKillSwitch({ scope: "global", targetUserId: null, reason: "Notfall", by: { id: A, role: "admin" } });
    expect(res.jobs).toBeGreaterThanOrEqual(1);
    const [jobB] = await withUser(B, () => m.db.db.select().from(jobs).where(eq(jobs.id, ids[B]!.jobId)));
    expect(jobB?.status).toBe("cancelled");
    const blocked = await call(B, ids[B]!.threadId, "g1", "list_files", {});
    expect(blocked.output).toMatch(/Globaler Kill Switch/);
    expect(await m.kill.releaseKillSwitch(res.killSwitch!.id, { id: B, role: "user" })).toBe(false);
    expect(await m.kill.releaseKillSwitch(res.killSwitch!.id, { id: A, role: "admin" })).toBe(true);
    expect((await call(B, ids[B]!.threadId, "g2", "list_files", {})).output).toBe("ok");
  });
});
