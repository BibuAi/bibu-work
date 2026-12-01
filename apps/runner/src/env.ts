import os from "node:os";
import path from "node:path";
import { z } from "zod";

const Env = z.object({
  CORE_URL: z.string().default("ws://core:4001/runner/ws"),
  RUNNER_TOKEN: z.string().min(8),
  RUNNER_ID: z.string().default(os.hostname()),
  RUNNER_NAME: z.string().default("Lokaler Runner"),
  RUNNER_LABELS: z.string().default("local,home"),
  DATA_DIR: z.string().default("./data"),
  BOX_IMAGE: z.string().default("bibu-box:latest"),
  BOX_MOUNT_MODE: z.enum(["volume", "bind"]).default("volume"),
  BIBU_DATA_VOLUME: z.string().default("bibu-data"),
  HOST_DATA_DIR: z.string().optional(),
  // A Bot's VM is paused (stopped, not removed) after a day without use.
  BOX_IDLE_MINUTES: z.coerce.number().default(1440),
  BOX_MEMORY_MB: z.coerce.number().default(2048),
  BOX_CPUS: z.coerce.number().default(2),
  BOX_USER: z.string().default("1000:1000"),
  BOX_DESKTOP_IMAGE: z.string().default("bibuwork-box-desktop:latest"),
  RUNNER_SCREEN: z.enum(["true", "false"]).default("false"),
  BOX_API_URL: z.string().optional(),
  RUNNER_SHARED_DATA: z.enum(["true", "false"]).default("false"),
  BOX_PIDS: z.coerce.number().int().default(512),
  BOX_SUBNET_POOL: z.string().default("10.213.0.0/16"),
  EGRESS_CONFIG_DIR: z.string().default("/egress"),
  DOCKER_HOST: z.string().optional(),
  DOCKER_GUARD_TOKEN: z.string().optional(),
  DOCKER_SOCKET: z.string().default(process.platform === "win32" ? "//./pipe/docker_engine" : "/var/run/docker.sock"),
  LOG_LEVEL: z.string().default("info"),
});

const parsed = Env.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== "")));

export const env = {
  ...parsed,
  DATA_DIR: path.resolve(parsed.DATA_DIR),
  HOST_DATA_DIR: parsed.HOST_DATA_DIR ? path.resolve(parsed.HOST_DATA_DIR) : path.resolve(parsed.DATA_DIR),
  labels: parsed.RUNNER_LABELS.split(",").map((s) => s.trim()).filter(Boolean),
  boxApiUrl: parsed.BOX_API_URL ?? `${new URL(parsed.CORE_URL.replace(/^ws/, "http")).origin}/box-api`,
};
