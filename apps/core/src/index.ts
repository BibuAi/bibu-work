import { mkdir } from "node:fs/promises";
import { serve } from "@hono/node-server";
import { runMigrations } from "@bibu/db";
import { env } from "./env";
import { log } from "./log";
import { createApp } from "./http/app";
import { attachRunnerHub, markAllRunnersDisconnected } from "./runner/hub";
import { boss, QUEUES, startQueue } from "./queue";
import { runJob } from "./agent/loop";
import { recoverJobs } from "./agent/jobs";
import { runAutomation, tick } from "./automations/service";
import { refreshExpiringChatgptTokens } from "./models/chatgpt/auth";
import { initPush } from "./services/notify";

async function main(): Promise<void> {
  await mkdir(env.DATA_DIR, { recursive: true });
  log.info("Starte Migrationen");
  await runMigrations(env.DATABASE_URL);
  await markAllRunnersDisconnected();
  await initPush();
  await startQueue();

  await boss.work<{ jobId: string }>(QUEUES.agentRun, { localConcurrency: 8 }, async ([job]) => {
    if (job) await runJob(job.data.jobId);
  });
  await boss.work<{ automationId: string; payload: Record<string, unknown> | null }>(QUEUES.automationRun, { localConcurrency: 4 }, async ([job]) => {
    if (job) await runAutomation(job.data.automationId, job.data.payload);
  });
  await boss.work(QUEUES.automationTick, async () => {
    await tick();
  });
  await boss.work(QUEUES.tokenRefresh, async () => {
    await refreshExpiringChatgptTokens();
  });

  const app = createApp();
  const server = serve({ fetch: app.fetch, port: env.CORE_PORT, hostname: "0.0.0.0" }, (info) => log.info({ port: info.port }, "Core läuft"));
  attachRunnerHub(server as unknown as Parameters<typeof attachRunnerHub>[0]);
  await recoverJobs();

  const shutdown = async (signal: string) => {
    log.info({ signal }, "Beende Core");
    await boss.stop({ graceful: true, timeout: 10_000 }).catch(() => undefined);
    server.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  log.fatal({ err }, "Core konnte nicht starten");
  process.exit(1);
});
