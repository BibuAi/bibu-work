import { z } from "zod";
import { createGuard } from "./guard/server";

const Env = z.object({
  GUARD_TOKEN: z.string().min(16),
  GUARD_RUNNER_ID: z.string().min(1),
  GUARD_IMAGES: z.string().min(1),
  GUARD_DATA_VOLUME: z.string().default("bibuwork-data"),
  GUARD_MOUNT_MODE: z.enum(["volume", "bind"]).default("volume"),
  GUARD_HOST_DATA_DIR: z.string().default("/data"),
  GUARD_BOX_USER: z.string().default("1000:1000"),
  GUARD_NETWORK_PREFIX: z.string().default("bibu-net-"),
  GUARD_SOCKET: z.string().default("/var/run/docker.sock"),
  GUARD_PORT: z.coerce.number().int().default(2375),
  LOG_LEVEL: z.string().default("info"),
});

const env = Env.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== "")));
const threshold = env.LOG_LEVEL === "debug" ? 20 : 30;

function log(entry: Record<string, unknown>): void {
  const level = typeof entry.level === "number" ? entry.level : 30;
  if (level < threshold) return;
  process.stdout.write(`${JSON.stringify({ time: Date.now(), service: "docker-guard", runner: env.GUARD_RUNNER_ID, ...entry })}\n`);
}

const server = createGuard({
  runnerId: env.GUARD_RUNNER_ID,
  images: env.GUARD_IMAGES.split(",").map((s) => s.trim()).filter(Boolean),
  dataVolume: env.GUARD_DATA_VOLUME,
  mountMode: env.GUARD_MOUNT_MODE,
  hostDataDir: env.GUARD_HOST_DATA_DIR,
  boxUser: env.GUARD_BOX_USER,
  networkPrefix: env.GUARD_NETWORK_PREFIX,
  socketPath: env.GUARD_SOCKET,
  token: env.GUARD_TOKEN,
  log,
});

server.listen(env.GUARD_PORT, "0.0.0.0", () => log({ level: 30, msg: "Docker Wächter bereit", port: env.GUARD_PORT }));

for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => server.close(() => process.exit(0)));
