import { createHash } from "node:crypto";
import { PassThrough } from "node:stream";
import { existsSync } from "node:fs";
import Docker from "dockerode";
import type { WorkspaceMount } from "@bibu/shared";
import { env } from "./env";
import { ensureDir } from "./fs-ops";
import { log } from "./log";

const docker = new Docker({ socketPath: env.DOCKER_SOCKET });

const LABEL_THREAD = "bibu.thread";
const LABEL_USER = "bibu.user";
const LABEL_RUNNER = "bibu.runner";
const LABEL_MOUNTS = "bibu.mounts";

function mountSignature(mount: WorkspaceMount): string {
  return createHash("sha1").update(JSON.stringify([mount.workspace, [...mount.plugins].sort((a, b) => a.name.localeCompare(b.name))])).digest("hex").slice(0, 16);
}
const MAX_CAPTURE = 256 * 1024;

const lastUsed = new Map<string, number>();
let imageReady: Promise<void> | null = null;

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
    docker.modem.followProgress(
      stream,
      (err: Error | null, output: Array<{ error?: string }>) => {
        const failed = output?.find((o) => o.error);
        if (err) reject(err);
        else if (failed?.error) reject(new Error(failed.error));
        else resolve();
      },
      (ev: { stream?: string }) => {
        if (ev.stream?.trim()) log.debug({ build: ev.stream.trim() }, "Box Image");
      },
    );
  });
}

async function prepareImage(): Promise<void> {
  if (await imageExists(env.BOX_IMAGE)) return;
  if (existsSync(`${env.BOX_BUILD_CONTEXT}/Dockerfile`)) {
    log.info({ image: env.BOX_IMAGE }, "Baue Box Image, das kann einige Minuten dauern");
    const stream = await docker.buildImage({ context: env.BOX_BUILD_CONTEXT, src: ["Dockerfile"] }, { t: env.BOX_IMAGE });
    await followProgress(stream);
    log.info({ image: env.BOX_IMAGE }, "Box Image gebaut");
    return;
  }
  log.info({ image: env.BOX_IMAGE }, "Lade Box Image");
  await followProgress(await docker.pull(env.BOX_IMAGE));
}

export function ensureImage(): Promise<void> {
  if (!imageReady) {
    imageReady = prepareImage().catch((err) => {
      imageReady = null;
      throw err;
    });
  }
  return imageReady;
}

async function findContainer(threadId: string): Promise<Docker.ContainerInfo | null> {
  const list = await docker.listContainers({ all: true, filters: { label: [`${LABEL_THREAD}=${threadId}`, `${LABEL_RUNNER}=${env.RUNNER_ID}`] } });
  return list[0] ?? null;
}

function mountFor(sub: string, target: string, readOnly: boolean): Docker.MountSettings {
  if (env.BOX_MOUNT_MODE === "bind") {
    return { Type: "bind", Source: `${env.HOST_DATA_DIR}/${sub}`, Target: target, ReadOnly: readOnly };
  }
  return { Type: "volume", Source: env.BIBU_DATA_VOLUME, Target: target, ReadOnly: readOnly, VolumeOptions: { Subpath: sub } } as Docker.MountSettings;
}

export async function ensureBox(threadId: string, userId: string, mount: WorkspaceMount): Promise<{ containerId: string; created: boolean }> {
  lastUsed.set(threadId, Date.now());
  const signature = mountSignature(mount);
  let existing = await findContainer(threadId);
  if (existing && existing.Labels[LABEL_MOUNTS] !== signature) {
    log.info({ threadId }, "Mounts geändert, Box wird neu erstellt");
    await docker.getContainer(existing.Id).remove({ force: true }).catch(() => undefined);
    existing = null;
  }
  if (existing) {
    if (existing.State !== "running") {
      events.onStatus(threadId, "starting");
      await docker.getContainer(existing.Id).start();
      events.onStatus(threadId, "running");
    }
    return { containerId: existing.Id, created: false };
  }
  events.onStatus(threadId, "starting");
  await ensureImage();
  await ensureDir(mount.workspace);
  for (const p of mount.plugins) await ensureDir(p.path);
  const mounts = [mountFor(mount.workspace, "/workspace", false), ...mount.plugins.map((p) => mountFor(p.path, `/plugins/${p.name}`, true))];
  const container = await docker.createContainer({
    Image: env.BOX_IMAGE,
    name: `bibu-box-${threadId.slice(0, 8)}-${Date.now().toString(36)}`,
    Cmd: ["sleep", "infinity"],
    WorkingDir: "/workspace",
    Tty: false,
    Labels: { [LABEL_THREAD]: threadId, [LABEL_USER]: userId, [LABEL_RUNNER]: env.RUNNER_ID, [LABEL_MOUNTS]: signature },
    Env: ["HOME=/root", "LANG=C.UTF-8", "BIBU_WORKSPACE=/workspace"],
    HostConfig: {
      Mounts: mounts,
      Memory: env.BOX_MEMORY_MB * 1024 * 1024,
      NanoCpus: Math.round(env.BOX_CPUS * 1e9),
      PidsLimit: 1024,
      NetworkMode: env.BOX_NETWORK,
      SecurityOpt: ["no-new-privileges"],
      Init: true,
    },
  });
  await container.start();
  events.onStatus(threadId, "running");
  log.info({ threadId, container: container.id }, "Box gestartet");
  return { containerId: container.id, created: true };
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

export async function execInBox(req: ExecRequest, onOutput: (stream: "stdout" | "stderr", data: string) => void) {
  const info = await findContainer(req.threadId);
  if (!info || info.State !== "running") throw new Error("Die Box läuft nicht. Sie muss zuerst gestartet werden.");
  lastUsed.set(req.threadId, Date.now());
  const started = Date.now();
  const cwd = req.cwd ? `/workspace/${req.cwd.replace(/^\/?workspace\/?/, "").replace(/^\/+/, "")}` : "/workspace";
  const container = docker.getContainer(info.Id);
  const exec = await container.exec({
    Cmd: ["setsid", "--wait", "bash", "-c", 'echo $$ > "$BIBU_PIDFILE"; exec timeout --signal=KILL "$BIBU_TIMEOUT" bash -lc \'mkdir -p "$BIBU_CWD" && cd "$BIBU_CWD" && eval "$BIBU_CMD"\''],
    Env: [...Object.entries(req.env ?? {}).map(([k, v]) => `${k}=${v}`), `BIBU_CMD=${req.command}`, `BIBU_CWD=${cwd}`, `BIBU_PIDFILE=${pidFile(req.execId)}`, `BIBU_TIMEOUT=${req.timeoutSec}s`],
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
  void container.exec({ Cmd: ["rm", "-f", pidFile(req.execId)] }).then((e) => e.start({})).catch(() => undefined);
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

const running = new Map<string, string>();

function pidFile(execId: string): string {
  return `/tmp/bibu-exec-${execId.replace(/[^a-zA-Z0-9-]/g, "")}.pid`;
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
  if (!info) return false;
  const c = docker.getContainer(info.Id);
  try {
    if (info.State === "running") await c.stop({ t: 5 });
  } catch (err) {
    log.warn({ err, threadId }, "Box Stop fehlgeschlagen");
  }
  await c.remove({ force: true }).catch(() => undefined);
  lastUsed.delete(threadId);
  events.onStatus(threadId, "stopped");
  log.info({ threadId }, "Box gestoppt");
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
  const list = await docker.listContainers({ all: true, filters: { label: [`${LABEL_RUNNER}=${env.RUNNER_ID}`] } });
  return {
    boxes: list.map((c) => {
      const threadId = c.Labels[LABEL_THREAD] ?? "";
      const lu = lastUsed.get(threadId) ?? c.Created * 1000;
      return { threadId, userId: c.Labels[LABEL_USER] ?? "", containerId: c.Id, running: c.State === "running", lastUsedAt: new Date(lu).toISOString() };
    }),
  };
}

export function startIdleReaper(): NodeJS.Timeout {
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
        if (Date.now() - lu > limit) await stopBox(b.threadId);
      }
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
