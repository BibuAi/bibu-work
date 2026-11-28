import { createServer } from "node:http";
import WebSocket from "ws";
import { CoreToRunner, runnerMethods, type RunnerToCore } from "@bibu/shared";
import { env } from "./env";
import { log } from "./log";
import { egressAvailable, ensureImage, screenAvailable, setBoxEvents, startIdleReaper, writeAllowlist } from "./boxes";
import { selectBackend } from "./backend";
import { detectKvm, kvmCapabilities } from "./kvm";

const backend = selectBackend("docker");
import { fsList, fsRead, fsRemove, fsWrite } from "./fs-ops";

let socket: WebSocket | null = null;
let connected = false;
let backoff = 1000;

function sendMsg(msg: RunnerToCore): void {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

setBoxEvents({ onStatus: (threadId, status) => sendMsg({ type: "box", threadId, status }) });

async function handle(id: string, method: string, params: unknown): Promise<unknown> {
  if (!(method in runnerMethods)) throw new Error(`Unbekannte Methode ${method}`);
  const schema = runnerMethods[method as keyof typeof runnerMethods].params;
  switch (method) {
    case "box.ensure": {
      const p = runnerMethods["box.ensure"].params.parse(params);
      return backend.ensure(p.threadId, p.userId, p.mount, p.network, p.desktop);
    }
    case "box.exec": {
      const p = runnerMethods["box.exec"].params.parse(params);
      return backend.exec({ ...p, execId: id }, (stream, data) => sendMsg({ type: "output", id, stream, data }));
    }
    case "box.cancel": {
      const p = runnerMethods["box.cancel"].params.parse(params);
      return { cancelled: await backend.cancel(p.execId) };
    }
    case "box.stop": {
      const p = runnerMethods["box.stop"].params.parse(params);
      return { stopped: await backend.stop(p.threadId) };
    }
    case "box.status": {
      const p = runnerMethods["box.status"].params.parse(params);
      return backend.status(p.threadId);
    }
    case "box.list":
      return backend.list();
    case "fs.remove": {
      const p = runnerMethods["fs.remove"].params.parse(params);
      return { removed: await fsRemove(p.root, p.path) };
    }
    case "egress.allowlist": {
      const p = runnerMethods["egress.allowlist"].params.parse(params);
      return { written: await writeAllowlist(p.domains) };
    }
    case "fs.read": {
      const p = runnerMethods["fs.read"].params.parse(params);
      return fsRead(p.root, p.path, p.encoding, p.maxBytes);
    }
    case "fs.write": {
      const p = runnerMethods["fs.write"].params.parse(params);
      return fsWrite(p.root, p.path, p.content, p.encoding);
    }
    case "fs.list": {
      const p = runnerMethods["fs.list"].params.parse(params);
      return fsList(p.root, p.path, p.recursive);
    }
    default:
      schema.parse(params);
      throw new Error(`Methode ${method} nicht implementiert`);
  }
}

async function connect(): Promise<void> {
  const capabilities = ["fs"];
  if (env.RUNNER_SHARED_DATA === "true") capabilities.push("shared-data");
  const kvm = await detectKvm();
  capabilities.push(...kvmCapabilities(kvm), `backend:${backend.kind}`);
  log.info({ kvm: kvm.kvm, cpuVirt: kvm.cpuVirt, reason: kvm.reason }, "Virtualisierung geprüft");
  if (await backend.available()) {
    capabilities.push("docker");
    if (await egressAvailable()) capabilities.push("egress");
    else log.warn("Kein Egress Proxy gefunden, Boxen laufen nur ohne Netz");
    if (await screenAvailable()) capabilities.push("screen");
  } else log.error("Docker ist nicht erreichbar, Boxen sind nicht verfügbar");

  const ws = new WebSocket(env.CORE_URL, { maxPayload: 64 * 1024 * 1024 });
  socket = ws;
  ws.on("open", () => {
    ws.send(
      JSON.stringify({
        type: "hello",
        token: env.RUNNER_TOKEN,
        runner: { id: env.RUNNER_ID, name: env.RUNNER_NAME, labels: env.labels, capabilities, version: "0.1.0" },
      } satisfies RunnerToCore),
    );
  });
  ws.on("message", (raw) => {
    let msg: CoreToRunner;
    try {
      msg = CoreToRunner.parse(JSON.parse(raw.toString()));
    } catch {
      return;
    }
    if (msg.type === "welcome") {
      connected = true;
      backoff = 1000;
      log.info({ core: env.CORE_URL }, "Mit Core verbunden");
    } else if (msg.type === "ping") {
      sendMsg({ type: "pong", at: msg.at });
    } else if (msg.type === "request") {
      handle(msg.id, msg.method, msg.params)
        .then((result) => sendMsg({ type: "response", id: msg.id, ok: true, result }))
        .catch((err: unknown) => {
          log.warn({ err, method: msg.method }, "Auftrag fehlgeschlagen");
          const code = (err as { code?: string }).code;
          const p = (msg.params as { path?: string } | null)?.path ?? "";
          const text =
            code === "ENOENT" ? `Datei oder Ordner nicht gefunden: ${p}` : code === "EISDIR" ? `Das ist ein Ordner: ${p}` : code === "EACCES" ? `Keine Berechtigung: ${p}` : err instanceof Error ? err.message : String(err);
          sendMsg({ type: "error", id: msg.id, ok: false, error: text });
        });
    }
  });
  ws.on("close", (code) => {
    connected = false;
    socket = null;
    log.warn({ code, retryInMs: backoff }, "Verbindung zum Core getrennt");
    setTimeout(() => void connect(), backoff);
    backoff = Math.min(backoff * 2, 30_000);
  });
  ws.on("error", (err) => log.warn({ err: err.message }, "Core Verbindung fehlgeschlagen"));
}

createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(connected ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: connected }));
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(4100);

startIdleReaper();
void connect();
const checkImage = () => void ensureImage().catch((err) => log.error({ err: err instanceof Error ? err.message : err }, "Box Image nicht verfügbar"));
checkImage();
setInterval(checkImage, 30 * 60_000).unref();
