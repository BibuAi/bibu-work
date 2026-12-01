import { and, eq } from "drizzle-orm";
import { plugins, projects, threads } from "@bibu/db";
import { projectWorkspace, type BoxNetwork } from "@bibu/shared";
import { db, withUser } from "../db";
import { onRunnerConnected, PRIVATE_LABEL, runnerHub } from "../runner/hub";
import type { RunnerClient } from "../runner/client";
import { networkForThread } from "./egress";

// Every Bot has its own VM (a box on a runner) that keeps running between chats: its folder is
// /workspace, what it installs stays. The runner pauses it after a day without use and starts it
// again on the next call. All chats of a Bot (and its subagents) work in the same VM.

export class NoRunnerError extends Error {}

type ThreadRow = typeof threads.$inferSelect;
type BotRow = typeof projects.$inferSelect;

export type BotRequirements = { labels: string[]; privat: boolean; screen: boolean };

function requirements(bot: BotRow): BotRequirements {
  const labels = bot.private ? [PRIVATE_LABEL] : [];
  return { labels, privat: bot.private, screen: bot.screen };
}

function fits(runner: RunnerClient, req: BotRequirements): boolean {
  return runner.info.labels.includes(PRIVATE_LABEL) === req.privat && req.labels.every((l) => runner.info.labels.includes(l)) && (!req.screen || runner.info.capabilities.includes("screen"));
}

async function loadBot(userId: string, botId: string): Promise<BotRow> {
  const [b] = await db.select().from(projects).where(and(eq(projects.id, botId), eq(projects.userId, userId)));
  if (!b) throw new Error("Bot nicht gefunden");
  return b;
}

async function loadThread(threadId: string, userId: string): Promise<ThreadRow> {
  const [t] = await db.select().from(threads).where(and(eq(threads.id, threadId), eq(threads.userId, userId)));
  if (!t) throw new Error("Chat nicht gefunden");
  return t;
}

/** The runner that holds the Bot's VM and folder. A Bot stays on its runner. */
export async function runnerForBot(userId: string, botId: string): Promise<RunnerClient> {
  const bot = await loadBot(userId, botId);
  const req = requirements(bot);
  if (bot.runnerId) {
    const r = runnerHub.get(bot.runnerId);
    if (!r) throw new NoRunnerError(`Der Runner von ${bot.name} ist nicht verbunden. Ein Bot bleibt auf seinem Runner.`);
    if (!fits(r, req)) throw new NoRunnerError(`Der Runner „${r.info.name}“ passt nicht zu ${bot.name} (${req.screen && !r.info.capabilities.includes("screen") ? "kein Bildschirm" : req.privat ? "privat nötig" : "kein privat Runner erlaubt"}).`);
    return r;
  }
  const selected = req.screen
    ? runnerHub.select({ labels: req.labels, privat: req.privat, capabilities: ["docker", "screen"] })
    : (runnerHub.select({ labels: req.labels, privat: req.privat, capabilities: ["docker"] }) ?? runnerHub.select({ labels: req.labels, privat: req.privat, capabilities: ["fs"] }));
  if (!selected) {
    throw new NoRunnerError(req.screen ? "Kein Runner mit Bildschirm verbunden." : req.privat ? "Kein privat Runner verbunden. Private Daten verlassen keinen anderen Runner." : "Kein passender Runner verbunden.");
  }
  await db.update(projects).set({ runnerId: selected.info.id }).where(eq(projects.id, bot.id));
  return selected;
}

/** A chat's files live in the folder of its home Bot. */
export async function runnerForThread(threadId: string, userId: string): Promise<RunnerClient> {
  const t = await loadThread(threadId, userId);
  if (!t.projectId) throw new NoRunnerError("Der Chat gehört zu keinem Bot.");
  return runnerForBot(userId, t.projectId);
}

export async function isPrivateBot(userId: string, botId: string): Promise<boolean> {
  return (await loadBot(userId, botId)).private;
}

export async function boxNetworkForBot(bot: BotRow, runner: RunnerClient): Promise<BoxNetwork> {
  if (runner.info.labels.includes(PRIVATE_LABEL)) return "none";
  if (!runner.info.capabilities.includes("egress")) return "none";
  return networkForThread(bot.networkMode ?? null);
}

/** Starts the Bot's VM if needed (or wakes it from its pause) and returns its runner. */
export async function ensureBotBox(userId: string, botId: string): Promise<RunnerClient> {
  const runner = await runnerForBot(userId, botId);
  if (!runner.info.capabilities.includes("docker")) throw new NoRunnerError("Der Runner dieses Bots kann keine VMs starten.");
  const bot = await loadBot(userId, botId);
  const enabled = runner.info.capabilities.includes("shared-data")
    ? await db
        .select({ name: plugins.name, path: plugins.path })
        .from(plugins)
        .where(and(eq(plugins.userId, userId), eq(plugins.enabled, true)))
    : [];
  await runner.ensureBox(bot.id, userId, { workspace: projectWorkspace(userId, bot.id), plugins: enabled }, await boxNetworkForBot(bot, runner), bot.screen);
  return runner;
}

/** Removes the Bot's VM (for example when its settings changed); the folder stays. */
export async function stopBotBox(userId: string, botId: string): Promise<void> {
  const bot = await loadBot(userId, botId).catch(() => null);
  if (!bot?.runnerId) return;
  await runnerHub.get(bot.runnerId)?.stopBox(bot.id).catch(() => undefined);
}

// VMs that belong to no Bot (boxes of the old per-chat model, or of deleted Bots) are removed when
// their runner connects, so paused containers do not pile up.
onRunnerConnected(async (runner) => {
  const boxes = await runner.listBoxes().catch(() => []);
  for (const b of boxes) {
    if (!b.userId) continue;
    const owned = await withUser(b.userId, () => db.select({ id: projects.id }).from(projects).where(eq(projects.id, b.threadId))).catch(() => null);
    if (owned && owned.length === 0) await runner.stopBox(b.threadId).catch(() => undefined);
  }
});
