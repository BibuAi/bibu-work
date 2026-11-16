import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import { connect } from "node:net";
import { timingSafeEqual } from "node:crypto";
import type { Duplex } from "node:stream";
import {
  connectTarget,
  createQuery,
  forceLabelFilter,
  imageAllowed,
  isBox,
  isEgress,
  isOwnNetwork,
  opQuery,
  parseRoute,
  pullAllowed,
  validateConnect,
  validateContainerCreate,
  validateExecCreate,
  validateNetworkCreate,
  type GuardConfig,
  type Route,
  type Verdict,
} from "./policy";

export type GuardOptions = GuardConfig & { socketPath: string; token: string; log: (entry: Record<string, unknown>) => void };

const MAX_BODY = 1024 * 1024;
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "x-bibu-guard", "host", "proxy-connection"]);

class Denied extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function tokenOk(header: string | string[] | undefined, token: string): boolean {
  const got = Buffer.from(Array.isArray(header) ? (header[0] ?? "") : (header ?? ""));
  const want = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Denied(413, "Anfrage zu groß"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function parseJson(buf: Buffer): unknown {
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString("utf8")) as unknown;
  } catch {
    throw new Denied(400, "Ungültiges JSON");
  }
}

function safeJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function forwardHeaders(h: IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined || HOP.has(k.toLowerCase())) continue;
    out[k] = Array.isArray(v) ? v.join(", ") : v;
  }
  return out;
}

export function createGuard(opts: GuardOptions) {
  const cfg: GuardConfig = opts;

  function docker(method: string, path: string): Promise<{ status: number; body: unknown }> {
    return new Promise((resolve, reject) => {
      const r = request({ socketPath: opts.socketPath, method, path, headers: { host: "docker" } }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({ status: res.statusCode ?? 500, body: safeJson(text) });
        });
      });
      r.on("error", reject);
      r.end();
    });
  }

  async function containerLabels(id: string): Promise<Record<string, string> | null> {
    const r = await docker("GET", `/containers/${encodeURIComponent(id)}/json`);
    if (r.status !== 200) return null;
    return ((r.body as { Config?: { Labels?: Record<string, string> } }).Config?.Labels ?? null) as Record<string, string> | null;
  }

  async function requireBox(id: string): Promise<void> {
    if (!isBox(await containerLabels(id), cfg)) throw new Denied(403, "Container gehört nicht zu den Boxen dieses Runners");
  }

  async function requireOwnExec(id: string): Promise<void> {
    const r = await docker("GET", `/exec/${encodeURIComponent(id)}/json`);
    const cid = (r.body as { ContainerID?: string } | null)?.ContainerID;
    if (r.status !== 200 || !cid) throw new Denied(404, "Exec unbekannt");
    await requireBox(cid);
  }

  async function requireOwnNetwork(id: string): Promise<void> {
    const r = await docker("GET", `/networks/${encodeURIComponent(id)}`);
    const n = r.body as { Name?: string; Labels?: Record<string, string> } | null;
    if (r.status !== 200 || !n || !isOwnNetwork(n.Name ?? "", n.Labels, cfg)) throw new Denied(403, "Netz gehört nicht zu diesem Runner");
  }

  function check(v: Verdict): void {
    if (!v.allow) throw new Denied(403, v.reason);
  }

  async function authorize(route: Route, method: string, query: URLSearchParams, body: Buffer | null): Promise<{ query: URLSearchParams; body: Buffer | null }> {
    switch (route.kind) {
      case "ping":
      case "version":
        return { query: new URLSearchParams(), body: null };
      case "containers.list":
      case "networks.list":
        return { query: forceLabelFilter(query, cfg), body: null };
      case "containers.create": {
        const parsed = parseJson(body ?? Buffer.alloc(0));
        check(validateContainerCreate(parsed, cfg));
        const q = createQuery(query);
        if (!q) throw new Denied(403, "Containername nicht erlaubt");
        return { query: q, body: Buffer.from(JSON.stringify(parsed)) };
      }
      case "container": {
        await requireBox(route.id);
        if (route.op === "exec") {
          const parsed = parseJson(body ?? Buffer.alloc(0));
          check(validateExecCreate(parsed, cfg));
          return { query: new URLSearchParams(), body: Buffer.from(JSON.stringify(parsed)) };
        }
        return { query: opQuery(route, query), body: method === "POST" ? Buffer.alloc(0) : null };
      }
      case "exec":
        await requireOwnExec(route.id);
        return { query: opQuery(route, query), body };
      case "image.inspect":
        if (!imageAllowed(route.name, cfg)) throw new Denied(403, "Image nicht erlaubt");
        return { query: new URLSearchParams(), body: null };
      case "image.pull": {
        if (!pullAllowed(query, cfg)) throw new Denied(403, "Image nicht erlaubt");
        const q = new URLSearchParams();
        q.set("fromImage", query.get("fromImage") ?? "");
        q.set("tag", query.get("tag") || "latest");
        return { query: q, body: Buffer.alloc(0) };
      }
      case "networks.create": {
        const parsed = parseJson(body ?? Buffer.alloc(0));
        check(validateNetworkCreate(parsed, cfg));
        return { query: new URLSearchParams(), body: Buffer.from(JSON.stringify(parsed)) };
      }
      case "network": {
        await requireOwnNetwork(route.id);
        if (route.op === "connect" || route.op === "disconnect") {
          const parsed = parseJson(body ?? Buffer.alloc(0));
          const target = connectTarget(parsed);
          if (!target) throw new Denied(403, "Ungültige Verbindung");
          const labels = await containerLabels(target.container);
          if (route.op === "connect") check(validateConnect(target, labels, cfg));
          else if (!isBox(labels, cfg) && !isEgress(labels, cfg)) throw new Denied(403, "Container gehört nicht zu diesem Runner");
          return { query: new URLSearchParams(), body: Buffer.from(JSON.stringify(parsed)) };
        }
        return { query: new URLSearchParams(), body: null };
      }
    }
  }

  function needsBody(route: Route): boolean {
    return route.kind === "containers.create" || route.kind === "networks.create" || (route.kind === "exec" && route.op === "start") || (route.kind === "container" && route.op === "exec") || (route.kind === "network" && (route.op === "connect" || route.op === "disconnect"));
  }

  function fail(res: ServerResponse, status: number, message: string): void {
    if (res.headersSent) return void res.destroy();
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: `Docker Wächter: ${message}` }));
  }

  async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://guard");
    const method = req.method ?? "GET";
    try {
      if (!tokenOk(req.headers["x-bibu-guard"], opts.token)) throw new Denied(401, "Token fehlt");
      const route = parseRoute(method, url.pathname);
      if (!route) throw new Denied(403, `${method} ${url.pathname} ist nicht erlaubt`);
      const raw = needsBody(route) ? await readBody(req) : null;
      if (!raw) req.resume();
      const allowed = await authorize(route, method, url.searchParams, raw);
      const qs = allowed.query.toString();
      const headers = forwardHeaders(req.headers);
      headers.host = "docker";
      if (allowed.body) {
        headers["content-length"] = String(allowed.body.length);
        if (allowed.body.length) headers["content-type"] = "application/json";
      }
      const up = request({ socketPath: opts.socketPath, method, path: `${url.pathname}${qs ? `?${qs}` : ""}`, headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, forwardHeaders(r.headers));
        r.pipe(res);
      });
      up.on("error", (err) => fail(res, 502, err.message));
      res.on("close", () => up.destroy());
      up.end(allowed.body ?? undefined);
      opts.log({ level: 20, msg: "erlaubt", method, path: url.pathname, kind: route.kind });
    } catch (err) {
      const status = err instanceof Denied ? err.status : 500;
      const message = err instanceof Error ? err.message : String(err);
      opts.log({ level: status >= 500 ? 50 : 40, msg: "abgelehnt", method, path: url.pathname, reason: message });
      fail(res, status, message);
    }
  }

  async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const url = new URL(req.url ?? "/", "http://guard");
    const method = req.method ?? "GET";
    try {
      if (!tokenOk(req.headers["x-bibu-guard"], opts.token)) throw new Denied(401, "Token fehlt");
      const route = parseRoute(method, url.pathname);
      if (!route || route.kind !== "exec" || route.op !== "start") throw new Denied(403, "Upgrade nur für Exec Start");
      await requireOwnExec(route.id);
      const upstream = connect(opts.socketPath);
      upstream.on("connect", () => {
        const lines = [`${method} ${url.pathname} HTTP/1.1`, "Host: docker"];
        for (let i = 0; i < req.rawHeaders.length; i += 2) {
          const k = req.rawHeaders[i] as string;
          if (["host", "x-bibu-guard"].includes(k.toLowerCase())) continue;
          lines.push(`${k}: ${req.rawHeaders[i + 1] ?? ""}`);
        }
        upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
        if (head.length) upstream.write(head);
        socket.pipe(upstream);
        upstream.pipe(socket);
      });
      const close = () => {
        upstream.destroy();
        socket.destroy();
      };
      upstream.on("error", close);
      socket.on("error", close);
      upstream.on("close", () => socket.destroy());
      socket.on("close", () => upstream.destroy());
      opts.log({ level: 20, msg: "erlaubt", method, path: url.pathname, kind: "exec.upgrade" });
    } catch (err) {
      const status = err instanceof Denied ? err.status : 500;
      const message = err instanceof Error ? err.message : String(err);
      opts.log({ level: 40, msg: "abgelehnt", method, path: url.pathname, reason: message });
      socket.end(`HTTP/1.1 ${status} Forbidden\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n${JSON.stringify({ message: `Docker Wächter: ${message}` })}`);
    }
  }

  const server = createServer((req, res) => void onRequest(req, res));
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => void onUpgrade(req, socket, head));
  return server;
}
