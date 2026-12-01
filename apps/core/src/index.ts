import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { boxApiApp } from "./http/routes/boxapi";
import { serve } from "@hono/node-server";
import { withJobOwner } from "@bibu/db";
import { env } from "./env";
import { log } from "./log";
import { createApp } from "./http/app";
import { sysDb } from "./db";
import { attachRunnerHub, markAllRunnersDisconnected } from "./runner/hub";
import { boss, QUEUES, startQueue } from "./queue";
import { runJob } from "./agent/loop";
import { recoverJobs } from "./agent/jobs";
import { runAutomation, tick } from "./automations/service";
import { refreshExpiringChatgptTokens } from "./models/chatgpt/auth";
import { initPush } from "./services/notify";

async function main(): Promise<void> {
  await mkdir(env.DATA_DIR, { recursive: true });
  await markAllRunnersDisconnected();
  await initPush();
  await startQueue();

  await boss.work<{ jobId: string }>(QUEUES.agentRun, { localConcurrency: 16 }, async ([job]) => {
    if (job) await withJobOwner(sysDb, job.data.jobId, () => runJob(job.data.jobId));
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
  const boxApiListener = getRequestListener(boxApiApp().fetch);
  const runnerServer = createServer((req, res) => {
    if (req.url?.startsWith("/box-api/")) {
      void boxApiListener(req, res);
      return;
    }
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  attachRunnerHub(runnerServer);
  runnerServer.listen(env.RUNNER_PORT, "0.0.0.0", () => log.info({ port: env.RUNNER_PORT }, "Runner Zugang bereit"));
  await recoverJobs();

  const shutdown = async (signal: string) => {
    log.info({ signal }, "Beende Core");
    await boss.stop({ graceful: true, timeout: 10_000 }).catch(() => undefined);
    server.close();
    runnerServer.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  log.fatal({ err }, "Core konnte nicht starten");
  process.exit(1);
});
