import os from "node:os";
import path from "node:path";
import { z } from "zod";

const Env = z.object({
  CORE_URL: z.string().default("ws://core:4000/runner/ws"),
  RUNNER_TOKEN: z.string().min(8),
  RUNNER_ID: z.string().default(os.hostname()),
  RUNNER_NAME: z.string().default("Lokaler Runner"),
  RUNNER_LABELS: z.string().default("local,home"),
  DATA_DIR: z.string().default("./data"),
  BOX_IMAGE: z.string().default("bibu-box:latest"),
  BOX_BUILD_CONTEXT: z.string().default("/app/box"),
  BOX_MOUNT_MODE: z.enum(["volume", "bind"]).default("volume"),
  BIBU_DATA_VOLUME: z.string().default("bibu-data"),
  HOST_DATA_DIR: z.string().optional(),
  BOX_IDLE_MINUTES: z.coerce.number().default(15),
  BOX_MEMORY_MB: z.coerce.number().default(2048),
  BOX_CPUS: z.coerce.number().default(2),
  BOX_NETWORK: z.string().optional(),
  DOCKER_SOCKET: z.string().default(process.platform === "win32" ? "//./pipe/docker_engine" : "/var/run/docker.sock"),
  LOG_LEVEL: z.string().default("info"),
});

const parsed = Env.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== "")));

export const env = {
  ...parsed,
  DATA_DIR: path.resolve(parsed.DATA_DIR),
  HOST_DATA_DIR: parsed.HOST_DATA_DIR ? path.resolve(parsed.HOST_DATA_DIR) : path.resolve(parsed.DATA_DIR),
  labels: parsed.RUNNER_LABELS.split(",").map((s) => s.trim()).filter(Boolean),
};
