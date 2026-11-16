import { and, eq } from "drizzle-orm";
import { plugins, projects, threads } from "@bibu/db";
import { workspaceFor, type BoxNetwork } from "@bibu/shared";
import { db } from "../db";
import { PRIVATE_LABEL, runnerHub } from "../runner/hub";
import type { RunnerClient } from "../runner/client";
import { networkForThread } from "./egress";

export class NoRunnerError extends Error {}

type ThreadRow = typeof threads.$inferSelect;
type ProjectRow = typeof projects.$inferSelect;

export type ThreadRequirements = { labels: string[]; privat: boolean; screen: boolean; project: ProjectRow | null };

export async function threadRequirements(t: ThreadRow): Promise<ThreadRequirements> {
  const [project] = t.projectId ? await db.select().from(projects).where(eq(projects.id, t.projectId)) : [];
  const labels = [...new Set([...t.runnerLabels, ...(project?.private ? [PRIVATE_LABEL] : [])])];
  return { labels, privat: labels.includes(PRIVATE_LABEL), screen: t.permissionMode === "screen", project: project ?? null };
}

function fits(runner: RunnerClient, req: ThreadRequirements): boolean {
  return runner.info.labels.includes(PRIVATE_LABEL) === req.privat && req.labels.every((l) => runner.info.labels.includes(l)) && (!req.screen || runner.info.capabilities.includes("screen"));
}

async function loadThread(threadId: string, userId: string): Promise<ThreadRow> {
  const [t] = await db.select().from(threads).where(and(eq(threads.id, threadId), eq(threads.userId, userId)));
  if (!t) throw new Error("Thread nicht gefunden");
  return t;
}

export async function runnerForThread(threadId: string, userId: string): Promise<RunnerClient> {
  const t = await loadThread(threadId, userId);
  const req = await threadRequirements(t);
  const bound = t.runnerId ?? req.project?.runnerId ?? null;
  if (bound) {
    const r = runnerHub.get(bound);
    if (!r) throw new NoRunnerError(`Der Runner „${bound}“ dieses Threads ist nicht verbunden. Ein Thread bleibt auf seinem Runner.`);
    if (!fits(r, req)) throw new NoRunnerError(`Der Runner „${r.info.name}“ erfüllt die Anforderungen dieses Threads nicht (${req.screen && !r.info.capabilities.includes("screen") ? "kein Bildschirm" : req.privat ? "privat nötig" : "kein privat Runner erlaubt"}).`);
    if (!t.runnerId) await db.update(threads).set({ runnerId: r.info.id }).where(eq(threads.id, t.id));
    return r;
  }
  const selected = req.screen
    ? runnerHub.select({ labels: req.labels, privat: req.privat, capabilities: ["docker", "screen"] })
    : (runnerHub.select({ labels: req.labels, privat: req.privat, capabilities: ["docker"] }) ?? runnerHub.select({ labels: req.labels, privat: req.privat, capabilities: ["fs"] }));
  if (!selected) {
    throw new NoRunnerError(
      req.screen
        ? "Kein Runner mit Bildschirm verbunden."
        : req.privat
          ? "Kein privat Runner verbunden. Private Daten verlassen keinen anderen Runner."
          : `Kein passender Runner verbunden${req.labels.length ? ` (Labels: ${req.labels.join(", ")})` : ""}.`,
    );
  }
  await db.update(threads).set({ runnerId: selected.info.id }).where(eq(threads.id, t.id));
  if (req.project && !req.project.runnerId) await db.update(projects).set({ runnerId: selected.info.id }).where(eq(projects.id, req.project.id));
  return selected;
}

export async function isPrivateThread(threadId: string, userId: string): Promise<boolean> {
  return (await threadRequirements(await loadThread(threadId, userId))).privat;
}

export async function boxNetworkFor(t: ThreadRow, runner: RunnerClient): Promise<BoxNetwork> {
  if (runner.info.labels.includes(PRIVATE_LABEL)) return "none";
  if (!runner.info.capabilities.includes("egress")) return "none";
  return networkForThread(t.networkMode);
}

export async function ensureThreadBox(threadId: string, userId: string): Promise<RunnerClient> {
  const runner = await runnerForThread(threadId, userId);
  if (!runner.info.capabilities.includes("docker")) throw new NoRunnerError("Der Runner dieses Threads kann keine Boxen starten.");
  const t = await loadThread(threadId, userId);
  const enabled = runner.info.capabilities.includes("shared-data")
    ? await db
        .select({ name: plugins.name, path: plugins.path })
        .from(plugins)
        .where(and(eq(plugins.userId, userId), eq(plugins.enabled, true)))
    : [];
  await runner.ensureBox(threadId, userId, { workspace: workspaceFor(userId, t), plugins: enabled }, await boxNetworkFor(t, runner), t.permissionMode === "screen");
  return runner;
}
