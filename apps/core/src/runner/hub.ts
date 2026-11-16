import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { eq } from "drizzle-orm";
import { WebSocketServer, type WebSocket } from "ws";
import { runners } from "@bibu/db";
import {
  type CoreToRunner,
  RunnerToCore,
  runnerMethods,
  type RunnerInfo,
  type RunnerMethod,
  type RunnerParams,
  type RunnerResult,
  type WorkspaceMount,
  type BoxNetwork,
} from "@bibu/shared";
import { sysDb as db } from "../db";
import { env } from "../env";
import { log } from "../log";
import { bus } from "../bus";
import type { ExecOptions, RunnerClient, RunnerRequirements } from "./client";

type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  onOutput?: (stream: "stdout" | "stderr", data: string) => void;
  timer: NodeJS.Timeout;
};

function send(ws: WebSocket, msg: CoreToRunner): void {
  ws.send(JSON.stringify(msg));
}

class WsRunnerClient implements RunnerClient {
  private pending = new Map<string, Pending>();
  private runningBoxes = new Set<string>();
  private inflight = 0;
  connected = true;

  constructor(
    readonly info: RunnerInfo,
    private ws: WebSocket,
  ) {}

  get load(): number {
    return this.runningBoxes.size + this.inflight;
  }

  disconnect(code: number, reason: string): void {
    this.ws.close(code, reason);
  }

  handle(msg: RunnerToCore): void {
    if (msg.type === "response" || msg.type === "error") {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.type === "response") p.resolve(msg.result);
      else p.reject(new Error(msg.error));
    } else if (msg.type === "output") {
      this.pending.get(msg.id)?.onOutput?.(msg.stream, msg.data);
    } else if (msg.type === "box") {
      if (msg.status === "running") this.runningBoxes.add(msg.threadId);
      else if (msg.status === "stopped") this.runningBoxes.delete(msg.threadId);
      bus.thread(msg.threadId, { type: "box.status", status: msg.status, runnerId: this.info.id });
    }
  }

  close(): void {
    this.connected = false;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("Verbindung zum Runner getrennt"));
    }
    this.pending.clear();
  }

  call<M extends RunnerMethod>(
    method: M,
    params: RunnerParams<M>,
    opts: { timeoutMs: number; onOutput?: Pending["onOutput"]; signal?: AbortSignal } = { timeoutMs: 60_000 },
  ): Promise<RunnerResult<M>> {
    if (!this.connected) return Promise.reject(new Error(`Runner ${this.info.name} ist nicht verbunden`));
    const id = randomUUID();
    const schema = runnerMethods[method];
    return new Promise<RunnerResult<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Runner Zeitüberschreitung bei ${method}`));
      }, opts.timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          const parsed = schema.result.safeParse(v);
          if (parsed.success) resolve(parsed.data as RunnerResult<M>);
          else reject(new Error(`Ungültige Runner Antwort für ${method}`));
        },
        reject,
        onOutput: opts.onOutput,
        timer,
      });
      opts.signal?.addEventListener("abort", () => {
        const p = this.pending.get(id);
        if (!p) return;
        if (method === "box.exec") send(this.ws, { type: "request", id: randomUUID(), method: "box.cancel", params: { execId: id } });
        this.pending.delete(id);
        clearTimeout(p.timer);
        reject(new Error("abgebrochen"));
      });
      send(this.ws, { type: "request", id, method, params });
    });
  }

  ensureBox(threadId: string, userId: string, mount: WorkspaceMount, network: BoxNetwork, desktop: boolean) {
    return this.call("box.ensure", { threadId, userId, mount, network, desktop }, { timeoutMs: 300_000 });
  }

  async setAllowlist(domains: string[]) {
    await this.call("egress.allowlist", { domains }, { timeoutMs: 20_000 });
  }

  async exec(threadId: string, command: string, opts: ExecOptions) {
    this.inflight++;
    try {
      return await this.call(
        "box.exec",
        { threadId, command, cwd: opts.cwd, timeoutSec: opts.timeoutSec, env: opts.env, stdin: opts.stdin },
        { timeoutMs: (opts.timeoutSec + 30) * 1000, onOutput: opts.onOutput, signal: opts.signal },
      );
    } finally {
      this.inflight--;
    }
  }

  async removePath(root: string, path: string) {
    await this.call("fs.remove", { root, path }, { timeoutMs: 60_000 });
  }

  async stopBox(threadId: string) {
    await this.call("box.stop", { threadId }, { timeoutMs: 60_000 });
  }

  boxStatus(threadId: string) {
    return this.call("box.status", { threadId }, { timeoutMs: 20_000 });
  }

  async listBoxes() {
    return (await this.call("box.list", {}, { timeoutMs: 20_000 })).boxes;
  }

  readFile(root: string, path: string, encoding: "utf8" | "base64", maxBytes: number) {
    return this.call("fs.read", { root, path, encoding, maxBytes }, { timeoutMs: 60_000 });
  }

  writeFile(root: string, path: string, content: string, encoding: "utf8" | "base64") {
    return this.call("fs.write", { root, path, content, encoding }, { timeoutMs: 60_000 });
  }

  async listFiles(root: string, path: string, recursive = false) {
    return (await this.call("fs.list", { root, path, recursive }, { timeoutMs: 30_000 })).entries;
  }
}

const clients = new Map<string, WsRunnerClient>();
const connectHooks: Array<(c: RunnerClient) => Promise<void> | void> = [];

export function onRunnerConnected(fn: (c: RunnerClient) => Promise<void> | void): void {
  connectHooks.push(fn);
}

function equalSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function hashRunnerToken(token: string): string {
  return createHash("sha256").update(`bibu-runner:${token}`).digest("hex");
}

export function newRunnerToken(): string {
  return `brt_${randomBytes(32).toString("base64url")}`;
}

export const PRIVATE_LABEL = "privat";

type AuthResult = { ok: true; labels: string[]; managed: boolean } | { ok: false; code: number; reason: string };

export async function authenticateRunner(token: string, runner: RunnerInfo): Promise<AuthResult> {
  const [row] = await db.select().from(runners).where(eq(runners.id, runner.id));
  if (row?.managed) {
    if (!row.tokenHash || !equalSecret(row.tokenHash, hashRunnerToken(token))) return { ok: false, code: 4003, reason: "unauthorized" };
    if (row.blocked) return { ok: false, code: 4004, reason: "blocked" };
    return { ok: true, labels: row.labels, managed: true };
  }
  if (!equalSecret(token, env.RUNNER_TOKEN)) return { ok: false, code: 4003, reason: "unauthorized" };
  if (row?.blocked) return { ok: false, code: 4004, reason: "blocked" };
  return { ok: true, labels: runner.labels, managed: false };
}

export function selectRunner<T extends { info: RunnerInfo; load: number }>(clients: T[], req: RunnerRequirements): T | null {
  const wantedCaps = req.capabilities ?? ["docker"];
  const wantedLabels = req.labels ?? [];
  const privat = req.privat ?? wantedLabels.includes(PRIVATE_LABEL);
  const candidates = clients.filter(
    (c) =>
      wantedCaps.every((x) => c.info.capabilities.includes(x)) &&
      wantedLabels.every((x) => c.info.labels.includes(x)) &&
      c.info.labels.includes(PRIVATE_LABEL) === privat,
  );
  return [...candidates].sort((a, b) => a.load - b.load)[0] ?? null;
}

export const runnerHub = {
  list(): RunnerClient[] {
    return [...clients.values()].filter((c) => c.connected);
  },
  get(id: string | null | undefined): RunnerClient | null {
    if (!id) return null;
    const c = clients.get(id);
    return c?.connected ? c : null;
  },
  load(id: string): number | null {
    const c = clients.get(id);
    return c?.connected ? c.load : null;
  },
  select(req: RunnerRequirements = {}): RunnerClient | null {
    return selectRunner([...clients.values()].filter((c) => c.connected), req);
  },
  disconnect(id: string, reason: string): void {
    clients.get(id)?.disconnect(4004, reason);
  },
};

export function attachRunnerHub(server: { on(event: "upgrade", fn: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): void }): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    if (!req.url?.startsWith("/runner/ws")) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, req.socket.remoteAddress ?? null));
  });

  function onConnection(ws: WebSocket, address: string | null): void {
    let client: WsRunnerClient | null = null;
    const helloTimer = setTimeout(() => ws.close(4001, "hello timeout"), 10_000);
    const pingTimer = setInterval(() => {
      if (ws.readyState === ws.OPEN) send(ws, { type: "ping", at: Date.now() });
    }, 20_000);

    ws.on("message", async (raw) => {
      let parsed: RunnerToCore;
      try {
        parsed = RunnerToCore.parse(JSON.parse(raw.toString()));
      } catch {
        return;
      }
      if (!client) {
        if (parsed.type !== "hello") {
          ws.close(4003, "unauthorized");
          return;
        }
        const auth = await authenticateRunner(parsed.token, parsed.runner);
        if (!auth.ok) {
          log.warn({ runner: parsed.runner.id, reason: auth.reason, address }, "Runner abgewiesen");
          ws.close(auth.code, auth.reason);
          return;
        }
        clearTimeout(helloTimer);
        clients.get(parsed.runner.id)?.close();
        const r = { ...parsed.runner, labels: auth.labels };
        client = new WsRunnerClient(r, ws);
        clients.set(r.id, client);
        const now = new Date();
        if (auth.managed) {
          await db
            .update(runners)
            .set({ reportedLabels: parsed.runner.labels, capabilities: r.capabilities, version: r.version, connected: true, lastSeenAt: now, address })
            .where(eq(runners.id, r.id));
        } else {
          await db
            .insert(runners)
            .values({ id: r.id, name: r.name, labels: r.labels, reportedLabels: r.labels, capabilities: r.capabilities, version: r.version, connected: true, lastSeenAt: now, address })
            .onConflictDoUpdate({
              target: runners.id,
              set: { name: r.name, labels: r.labels, reportedLabels: r.labels, capabilities: r.capabilities, version: r.version, connected: true, lastSeenAt: now, address },
            });
        }
        send(ws, { type: "welcome", coreVersion: "0.1.0" });
        log.info({ runner: r.id, labels: r.labels, capabilities: r.capabilities }, "Runner verbunden");
        const connected = client;
        for (const fn of connectHooks) void Promise.resolve(fn(connected)).catch((err: unknown) => log.warn({ err }, "Runner Hook fehlgeschlagen"));
        return;
      }
      if (parsed.type === "pong") {
        await db.update(runners).set({ lastSeenAt: new Date() }).where(eq(runners.id, client.info.id));
        return;
      }
      client.handle(parsed);
    });

    ws.on("close", async () => {
      clearTimeout(helloTimer);
      clearInterval(pingTimer);
      if (client) {
        client.close();
        if (clients.get(client.info.id) === client) {
          clients.delete(client.info.id);
          await db.update(runners).set({ connected: false }).where(eq(runners.id, client.info.id));
        }
        log.warn({ runner: client.info.id }, "Runner getrennt");
      }
    });
    ws.on("error", (err) => log.warn({ err }, "Runner Socket Fehler"));
  }
}

export async function markAllRunnersDisconnected(): Promise<void> {
  await db.update(runners).set({ connected: false });
}
