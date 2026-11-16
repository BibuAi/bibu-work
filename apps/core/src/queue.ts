import { PgBoss } from "pg-boss";
import { env } from "./env";
import { log } from "./log";

export const QUEUES = {
  agentRun: "agent-run",
  automationTick: "automation-tick",
  automationRun: "automation-run",
  tokenRefresh: "chatgpt-token-refresh",
} as const;

export const boss = new PgBoss({ connectionString: env.DATABASE_SYSTEM_URL, schema: "pgboss", createSchema: false });
boss.on("error", (err: unknown) => log.error({ err }, "pg-boss Fehler"));

export async function startQueue(): Promise<void> {
  await boss.start();
  await boss.createQueue(QUEUES.agentRun, { expireInSeconds: 60 * 60 * 6, retryLimit: 0 });
  await boss.createQueue(QUEUES.automationTick, { expireInSeconds: 300, retryLimit: 0 });
  await boss.createQueue(QUEUES.automationRun, { expireInSeconds: 600, retryLimit: 1 });
  await boss.createQueue(QUEUES.tokenRefresh, { expireInSeconds: 300, retryLimit: 0 });
  await boss.schedule(QUEUES.automationTick, "* * * * *");
  await boss.schedule(QUEUES.tokenRefresh, "*/30 * * * *");
}

export async function enqueueJob(jobId: string): Promise<void> {
  await boss.send(QUEUES.agentRun, { jobId }, { singletonKey: jobId });
}
