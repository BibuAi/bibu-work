import { and, eq } from "drizzle-orm";
import { plugins, threads } from "@bibu/db";
import { workspaceFor } from "@bibu/shared";
import { db } from "../db";
import { runnerHub } from "../runner/hub";
import type { RunnerClient } from "../runner/client";
import { networkForThread } from "./egress";

export class NoRunnerError extends Error {}

export async function runnerForThread(threadId: string, userId: string): Promise<RunnerClient> {
  const [t] = await db.select().from(threads).where(and(eq(threads.id, threadId), eq(threads.userId, userId)));
  if (!t) throw new Error("Thread nicht gefunden");
  const assigned = runnerHub.get(t.runnerId);
  if (assigned) return assigned;
  const selected = runnerHub.select({ capabilities: ["docker"] }) ?? runnerHub.select({ capabilities: ["fs"] });
  if (!selected) throw new NoRunnerError("Kein Runner verbunden. Bitte prüfe den Runner Dienst.");
  await db.update(threads).set({ runnerId: selected.info.id }).where(eq(threads.id, threadId));
  return selected;
}

export async function ensureThreadBox(threadId: string, userId: string): Promise<RunnerClient> {
  const runner = await runnerForThread(threadId, userId);
  if (!runner.info.capabilities.includes("docker")) throw new NoRunnerError("Der Runner dieses Threads kann keine Boxen starten.");
  const [t] = await db.select().from(threads).where(and(eq(threads.id, threadId), eq(threads.userId, userId)));
  if (!t) throw new Error("Thread nicht gefunden");
  const enabled = await db
    .select({ name: plugins.name, path: plugins.path })
    .from(plugins)
    .where(and(eq(plugins.userId, userId), eq(plugins.enabled, true)));
  await runner.ensureBox(threadId, userId, { workspace: workspaceFor(userId, t), plugins: enabled }, await networkForThread(t.networkMode));
  return runner;
}
