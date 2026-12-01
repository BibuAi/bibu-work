import { createHash, randomInt } from "node:crypto";
import { PassThrough } from "node:stream";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import Docker from "dockerode";
import type { BoxNetwork, WorkspaceMount } from "@bibu/shared";
import { env } from "./env";
import { ensureDir } from "./fs-ops";
import { log } from "./log";
import { subnetAt, subnetCount } from "./subnets";

function dockerClient(): Docker {
  if (env.DOCKER_HOST) {
    const u = new URL(env.DOCKER_HOST.replace(/^tcp:/, "http:"));
    return new Docker({ host: u.hostname, port: Number(u.port || 2375), protocol: "http", headers: env.DOCKER_GUARD_TOKEN ? { "x-bibu-guard": env.DOCKER_GUARD_TOKEN } : {} });
  }
  return new Docker({ socketPath: env.DOCKER_SOCKET });
}

const docker = dockerClient();

const LABEL_THREAD = "bibu.thread";
const LABEL_USER = "bibu.user";
const LABEL_RUNNER = "bibu.runner";
const LABEL_MOUNTS = "bibu.mounts";
const LABEL_NETWORK = "bibu.network";
const NETWORK_PREFIX = "bibu-net-";
const PROXY_URL = "http://egress:3128";

function signature(mount: WorkspaceMount, network: BoxNetwork, desktop: boolean): string {
  return createHash("sha1")
    .update(JSON.stringify([mount.workspace, [...mount.plugins].sort((a, b) => a.name.localeCompare(b.name)), network, env.BOX_USER, desktop]))
    .digest("hex")
    .slice(0, 16);
}

const MAX_CAPTURE = 256 * 1024;

const lastUsed = new Map<string, number>();

export type BoxEvents = { onStatus: (threadId: string, status: "starting" | "running" | "stopped") => void };
let events: BoxEvents = { onStatus: () => undefined };
export function setBoxEvents(e: BoxEvents): void {
  events = e;
}

async function imageExists(name: string): Promise<boolean> {
  try {
    await docker.getImage(name).inspect();
    return true;
  } catch {
    return false;
  }
}

async function followProgress(stream: NodeJS.ReadableStream): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    docker.modem.followProgress(stream, (err: Error | null, output: Array<{ error?: string }>) => {
      const failed = output?.find((o) => o.error);
      if (err) reject(err);
      else if (failed?.error) reject(new Error(failed.error));
      else resolve();
    });
  });
}

export const MISSING_IMAGE_HINT =
  "Das Box Image fehlt auf diesem Rechner. Meist hat eine automatische Docker Bereinigung (zum Beispiel die tägliche Bereinigung in Dokploy) es gelöscht. Deploye den Stack neu oder baue es mit docker compose build box-image.";

export function isMissingImage(err: unknown): boolean {
  const e = err as { statusCode?: number; json?: { message?: string }; message?: string } | null;
  const text = `${e?.json?.message ?? ""} ${e?.message ?? ""}`;
  return /no such image/i.test(text) || (e?.statusCode === 404 && /image/i.test(text));
}

async function prepareImage(image: string): Promise<void> {
  if (await imageExists(image)) return;
  log.info({ image }, "Lade Box Image");
  try {
    await followProgress(await docker.pull(image));
  } catch (err) {
    log.error({ image, err: err instanceof Error ? err.message : String(err) }, "Box Image fehlt");
    throw new Error(`${MISSING_IMAGE_HINT} (${image})`, { cause: err });
  }
}

const imagesPending = new Map<string, Promise<void>>();

/** Prüft bei jedem Start, ob das Image noch da ist. Ein einmal gefundenes Image kann später weggeräumt werden. */
export function ensureImage(image = env.BOX_IMAGE): Promise<void> {
  let p = imagesPending.get(image);
  if (!p) {
    p = prepareImage(image).finally(() => imagesPending.delete(image));
    imagesPending.set(image, p);
  }
  return p;
}

export async function screenAvailable(): Promise<boolean> {
  return env.RUNNER_SCREEN === "true" && (await imageExists(env.BOX_DESKTOP_IMAGE));
}

async function findContainer(threadId: string): Promise<Docker.ContainerInfo | null> {
  const list = await docker.listContainers({ all: true, filters: { label: [`${LABEL_THREAD}=${threadId}`, `${LABEL_RUNNER}=${env.RUNNER_ID}`] } });
  return list[0] ?? null;
}

async function egressContainer(mode: "list" | "open"): Promise<string | null> {
  const list = await docker.listContainers({ filters: { label: [`bibu.egress=${mode}`, `${LABEL_RUNNER}=${env.RUNNER_ID}`], status: ["running"] } });
  return list[0]?.Id ?? null;
}

export async function egressAvailable(): Promise<boolean> {
  try {
    return Boolean((await egressContainer("list")) && (await egressContainer("open")));
  } catch {
    return false;
  }
}

async function threadNetworks(threadId: string): Promise<Docker.NetworkInspectInfo[]> {
  return docker.listNetworks({ filters: { label: [`${LABEL_THREAD}=${threadId}`, `${LABEL_RUNNER}=${env.RUNNER_ID}`] } });
}

async function removeNetwork(net: { Id: string; Name: string }): Promise<void> {
  const n = docker.getNetwork(net.Id);
  try {
    const info = (await n.inspect()) as { Containers?: Record<string, unknown> };
    for (const cid of Object.keys(info.Containers ?? {})) await n.disconnect({ Container: cid, Force: true }).catch(() => undefined);
    await n.remove();
  } catch (err) {
    log.warn({ err: err instanceof Error ? err.message : err, network: net.Name }, "Box Netz konnte nicht entfernt werden");
  }
}

async function createBoxNetwork(threadId: string, mode: "list" | "open"): Promise<string> {
  const egress = await egressContainer(mode);
  if (!egress) throw new Error(`Egress Proxy für ${mode === "list" ? "Nur Liste" : "Offen"} läuft nicht auf diesem Runner`);
  const name = `${NETWORK_PREFIX}${threadId.slice(0, 8).toLowerCase()}-${Date.now().toString(36)}`;
  const total = subnetCount(env.BOX_SUBNET_POOL);
  const start = randomInt(total);
  let lastErr: unknown = null;
  for (let i = 0; i < Math.min(total, 64); i++) {
    const subnet = subnetAt(env.BOX_SUBNET_POOL, (start + i) % total);
    try {
      const net = await docker.createNetwork({
        Name: name,
        Driver: "bridge",
        Internal: true,
        CheckDuplicate: true,
        Labels: { [LABEL_RUNNER]: env.RUNNER_ID, [LABEL_THREAD]: threadId, [LABEL_NETWORK]: mode },
        IPAM: { Config: [{ Subnet: subnet }] },
      });
      await net.connect({ Container: egress, EndpointConfig: { Aliases: ["egress"] } });
      return name;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!/overlap|in use|conflict/i.test(msg)) break;
    }
  }
  throw new Error(`Box Netz konnte nicht angelegt werden: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

async function ensureEgressAttached(threadId: string, mode: "list" | "open"): Promise<void> {
  const egress = await egressContainer(mode);
  if (!egress) throw new Error("Egress Proxy läuft nicht auf diesem Runner");
  for (const net of await threadNetworks(threadId)) {
    const info = (await docker.getNetwork(net.Id).inspect()) as { Containers?: Record<string, unknown> };
    if (!Object.keys(info.Containers ?? {}).includes(egress)) await docker.getNetwork(net.Id).connect({ Container: egress, EndpointConfig: { Aliases: ["egress"] } });
  }
}

function mountFor(sub: string, target: string, readOnly: boolean): Docker.MountSettings {
  if (env.BOX_MOUNT_MODE === "bind") {
    return { Type: "bind", Source: `${env.HOST_DATA_DIR}/${sub}`, Target: target, ReadOnly: readOnly };
  }
  return { Type: "volume", Source: env.BIBU_DATA_VOLUME, Target: target, ReadOnly: readOnly, VolumeOptions: { Subpath: sub } } as Docker.MountSettings;
}

function boxEnv(network: BoxNetwork): string[] {
  const base = ["HOME=/home/node", "LANG=C.UTF-8", "BIBU_WORKSPACE=/workspace"];
  if (network === "none") return base;
  return [...base, `HTTP_PROXY=${PROXY_URL}`, `HTTPS_PROXY=${PROXY_URL}`, `http_proxy=${PROXY_URL}`, `https_proxy=${PROXY_URL}`, "NO_PROXY=localhost,127.0.0.1", "no_proxy=localhost,127.0.0.1"];
}

async function removeBox(threadId: string, info: Docker.ContainerInfo | null): Promise<void> {
  if (info) await docker.getContainer(info.Id).remove({ force: true }).catch(() => undefined);
  for (const net of await threadNetworks(threadId).catch(() => [])) await removeNetwork(net);
}

export async function ensureBox(threadId: string, userId: string, mount: WorkspaceMount, network: BoxNetwork, desktop: boolean): Promise<{ containerId: string; created: boolean }> {
  if (desktop && env.RUNNER_SCREEN !== "true") throw new Error("Dieser Runner hat keinen Bildschirm");
  lastUsed.set(threadId, Date.now());
  const sig = signature(mount, network, desktop);
  const image = desktop ? env.BOX_DESKTOP_IMAGE : env.BOX_IMAGE;
  let existing = await findContainer(threadId);
  if (existing && existing.Labels[LABEL_MOUNTS] !== sig) {
    log.info({ threadId, network }, "Mounts oder Netz geändert, Box wird neu erstellt");
    await removeBox(threadId, existing);
    existing = null;
  }
  if (existing) {
    if (network !== "none") await ensureEgressAttached(threadId, network);
    if (existing.State !== "running") {
      events.onStatus(threadId, "starting");
      await docker.getContainer(existing.Id).start();
      events.onStatus(threadId, "running");
    }
    return { containerId: existing.Id, created: false };
  }
  events.onStatus(threadId, "starting");
  try {
    await ensureImage(image);
    await ensureDir(mount.workspace);
    for (const p of mount.plugins) await ensureDir(p.path);
    for (const net of await threadNetworks(threadId)) await removeNetwork(net);
  } catch (err) {
    events.onStatus(threadId, "stopped");
    throw err;
  }
  const mounts = [mountFor(mount.workspace, "/workspace", false), ...mount.plugins.map((p) => mountFor(p.path, `/plugins/${p.name}`, true))];
  try {
    const netName = network === "none" ? "none" : await createBoxNetwork(threadId, network);
    const container = await docker.createContainer({
      Image: image,
      name: `bibu-box-${threadId.slice(0, 8).toLowerCase()}-${Date.now().toString(36)}`,
      Cmd: desktop ? ["bibu-desktop"] : ["sleep", "infinity"],
      WorkingDir: "/workspace",
      Tty: false,
      User: env.BOX_USER,
      Labels: { [LABEL_THREAD]: threadId, [LABEL_USER]: userId, [LABEL_RUNNER]: env.RUNNER_ID, [LABEL_MOUNTS]: sig, [LABEL_NETWORK]: network },
      Env: boxEnv(network),
      HostConfig: {
        Mounts: mounts,
        Memory: env.BOX_MEMORY_MB * 1024 * 1024,
        NanoCpus: Math.round(env.BOX_CPUS * 1e9),
        PidsLimit: env.BOX_PIDS,
        NetworkMode: netName,
        SecurityOpt: ["no-new-privileges"],
        CapDrop: ["ALL"],
        Privileged: false,
        Init: true,
      },
    });
    await container.start();
    events.onStatus(threadId, "running");
    log.info({ threadId, container: container.id, network }, "Box gestartet");
    return { containerId: container.id, created: true };
  } catch (err) {
    for (const net of await threadNetworks(threadId).catch(() => [])) await removeNetwork(net);
    events.onStatus(threadId, "stopped");
    if (isMissingImage(err)) throw new Error(`${MISSING_IMAGE_HINT} (${image})`, { cause: err });
    throw err;
  }
}

export type ExecRequest = {
  execId: string;
  threadId: string;
  command: string;
  cwd?: string;
  timeoutSec: number;
  env?: Record<string, string>;
  stdin?: string;
};

const running = new Map<string, string>();

function pidFile(execId: string): string {
  return `/tmp/bibu-exec-${execId.replace(/[^a-zA-Z0-9-]/g, "")}.pid`;
}

export async function execInBox(req: ExecRequest, onOutput: (stream: "stdout" | "stderr", data: string) => void) {
  const info = await findContainer(req.threadId);
  if (!info || info.State !== "running") throw new Error("Die Box läuft nicht. Sie muss zuerst gestartet werden.");
  lastUsed.set(req.threadId, Date.now());
  const started = Date.now();
  const cwd = req.cwd ? `/workspace/${req.cwd.replace(/^\/?workspace\/?/, "").replace(/^\/+/, "")}` : "/workspace";
  const container = docker.getContainer(info.Id);
  const exec = await container.exec({
    Cmd: ["setsid", "--wait", "bash", "-c", 'echo $$ > "$BIBU_PIDFILE"; exec timeout --signal=KILL "$BIBU_TIMEOUT" bash -lc \'mkdir -p "$BIBU_CWD" && cd "$BIBU_CWD" && eval "$BIBU_CMD"\''],
    Env: [...Object.entries(req.env ?? {}).map(([k, v]) => `${k}=${v}`), `BIBU_API=${env.boxApiUrl}`, `BIBU_CMD=${req.command}`, `BIBU_CWD=${cwd}`, `BIBU_PIDFILE=${pidFile(req.execId)}`, `BIBU_TIMEOUT=${req.timeoutSec}s`],
    AttachStdout: true,
    AttachStderr: true,
    AttachStdin: req.stdin !== undefined,
    WorkingDir: "/workspace",
  });
  running.set(req.execId, info.Id);
  const stream = await exec.start({ hijack: true, stdin: req.stdin !== undefined });
  const out = new PassThrough();
  const err = new PassThrough();
  docker.modem.demuxStream(stream, out, err);
  let stdout = "";
  let stderr = "";
  let truncated = false;
  out.on("data", (c: Buffer) => {
    const s = c.toString("utf8");
    onOutput("stdout", s);
    if (stdout.length < MAX_CAPTURE) stdout += s;
    else truncated = true;
  });
  err.on("data", (c: Buffer) => {
    const s = c.toString("utf8");
    onOutput("stderr", s);
    if (stderr.length < MAX_CAPTURE) stderr += s;
    else truncated = true;
  });
  if (req.stdin !== undefined) {
    stream.write(req.stdin);
    (stream as unknown as { end: () => void }).end();
  }
  await new Promise<void>((resolve) => {
    stream.on("end", resolve);
    stream.on("close", resolve);
    stream.on("error", () => resolve());
  });
  running.delete(req.execId);
  void container
    .exec({ Cmd: ["rm", "-f", pidFile(req.execId)] })
    .then((e) => e.start({}))
    .catch(() => undefined);
  const inspected = await exec.inspect();
  const exitCode = inspected.ExitCode ?? -1;
  lastUsed.set(req.threadId, Date.now());
  return {
    exitCode,
    stdout: stdout.slice(0, MAX_CAPTURE),
    stderr: stderr.slice(0, MAX_CAPTURE),
    durationMs: Date.now() - started,
    timedOut: exitCode === 137 && Date.now() - started >= req.timeoutSec * 1000 - 500,
    truncated,
  };
}

export async function cancelExec(execId: string): Promise<boolean> {
  const containerId = running.get(execId);
  if (!containerId) return false;
  const c = docker.getContainer(containerId);
  const kill = await c.exec({ Cmd: ["bash", "-c", `p=$(cat ${pidFile(execId)} 2>/dev/null) && [ -n "$p" ] && kill -KILL -- -"$p"; rm -f ${pidFile(execId)}`], AttachStdout: true, AttachStderr: true });
  const s = await kill.start({});
  await new Promise<void>((resolve) => {
    s.on("end", resolve);
    s.on("close", resolve);
    s.on("error", () => resolve());
    s.resume();
  });
  running.delete(execId);
  log.info({ execId }, "Befehl in der Box abgebrochen");
  return true;
}

export async function stopBox(threadId: string): Promise<boolean> {
  const info = await findContainer(threadId);
  if (!info) {
    for (const net of await threadNetworks(threadId).catch(() => [])) await removeNetwork(net);
    return false;
  }
  const c = docker.getContainer(info.Id);
  try {
    if (info.State === "running") await c.stop({ t: 5 });
  } catch (err) {
    log.warn({ err, threadId }, "Box Stop fehlgeschlagen");
  }
  await removeBox(threadId, info);
  lastUsed.delete(threadId);
  events.onStatus(threadId, "stopped");
  log.info({ threadId }, "Box gestoppt");
  return true;
}

/** Pauses a VM after a long time without use: the container stops but stays, with everything
 *  installed in it. The next call starts it again (ensureBox). */
export async function pauseBox(key: string): Promise<boolean> {
  const info = await findContainer(key);
  if (!info || info.State !== "running") return false;
  try {
    await docker.getContainer(info.Id).stop({ t: 10 });
  } catch (err) {
    log.warn({ err, key }, "Box Pause fehlgeschlagen");
    return false;
  }
  events.onStatus(key, "stopped");
  log.info({ key }, "Box pausiert");
  return true;
}

export async function boxStatus(threadId: string) {
  const info = await findContainer(threadId);
  const lu = lastUsed.get(threadId);
  return {
    running: info?.State === "running",
    containerId: info?.Id ?? null,
    lastUsedAt: lu ? new Date(lu).toISOString() : null,
  };
}

export async function listBoxes() {
  const list = await docker.listContainers({ all: true, filters: { label: [`${LABEL_RUNNER}=${env.RUNNER_ID}`, LABEL_THREAD] } });
  return {
    boxes: list.map((c) => {
      const threadId = c.Labels[LABEL_THREAD] ?? "";
      const lu = lastUsed.get(threadId) ?? c.Created * 1000;
      return { threadId, userId: c.Labels[LABEL_USER] ?? "", containerId: c.Id, running: c.State === "running", lastUsedAt: new Date(lu).toISOString() };
    }),
  };
}

async function removeOrphanNetworks(): Promise<void> {
  const nets = await docker.listNetworks({ filters: { label: [`${LABEL_RUNNER}=${env.RUNNER_ID}`, LABEL_THREAD] } });
  const { boxes } = await listBoxes();
  const alive = new Set(boxes.map((b) => b.threadId));
  for (const n of nets) {
    const t = n.Labels?.[LABEL_THREAD];
    if (t && !alive.has(t) && n.Name.startsWith(NETWORK_PREFIX)) await removeNetwork(n);
  }
}

export function startIdleReaper(): NodeJS.Timeout {
  void removeOrphanNetworks().catch(() => undefined);
  return setInterval(async () => {
    try {
      const { boxes } = await listBoxes();
      const limit = env.BOX_IDLE_MINUTES * 60 * 1000;
      for (const b of boxes) {
        const lu = lastUsed.get(b.threadId);
        if (lu === undefined) {
          lastUsed.set(b.threadId, Date.now());
          continue;
        }
        if (b.running && Date.now() - lu > limit) await pauseBox(b.threadId);
      }
      await removeOrphanNetworks();
    } catch (err) {
      log.warn({ err }, "Leerlauf Prüfung fehlgeschlagen");
    }
  }, 60_000);
}

export async function dockerAvailable(): Promise<boolean> {
  try {
    await docker.ping();
    return true;
  } catch {
    return false;
  }
}

export async function writeAllowlist(domains: string[]): Promise<number> {
  const clean = [...new Set(domains.map((d) => d.trim().toLowerCase()).filter((d) => /^[a-z0-9.-]+$/.test(d) && d.includes(".")))];
  await mkdir(env.EGRESS_CONFIG_DIR, { recursive: true });
  const file = path.join(env.EGRESS_CONFIG_DIR, "allowlist");
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, `${clean.join("\n")}\n`, { mode: 0o644 });
  await rename(tmp, file);
  log.info({ domains: clean.length }, "Allowlist für den Egress Proxy geschrieben");
  return clean.length;
}
