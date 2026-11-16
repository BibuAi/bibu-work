import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, request, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createGuard } from "../src/guard/server";

const socketPath = process.platform === "win32" ? `\\\\.\\pipe\\bibu-guard-${process.pid}-${Date.now()}` : path.join(tmpdir(), `bibu-guard-${process.pid}-${Date.now()}.sock`);
const TOKEN = "guard-test-token-123456";

type Seen = { method: string; url: string; body: string };
const seen: Seen[] = [];

const containers: Record<string, Record<string, string>> = {
  box1: { "bibu.runner": "r1", "bibu.thread": "t1" },
  postgres: { "com.docker.compose.service": "postgres" },
  egress1: { "bibu.runner": "r1", "bibu.egress": "list" },
};
const execs: Record<string, string> = { ex1: "box1", ex2: "postgres" };

let upstream: Server;
let guard: Server;
let port = 0;

function call(method: string, p: string, body?: unknown, token: string | null = TOKEN): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = {};
    if (token) headers["x-bibu-guard"] = token;
    if (data) {
      headers["content-type"] = "application/json";
      headers["content-length"] = String(Buffer.byteLength(data));
    }
    const r = request({ host: "127.0.0.1", port, method, path: p, headers }, (res) => {
      let text = "";
      res.on("data", (c: Buffer) => (text += c.toString()));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
    });
    r.on("error", reject);
    r.end(data);
  });
}

beforeAll(async () => {
  upstream = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      const url = req.url ?? "";
      const c = /^\/containers\/([^/]+)\/json$/.exec(url);
      if (req.method === "GET" && c) {
        const labels = containers[c[1] as string];
        res.writeHead(labels ? 200 : 404, { "content-type": "application/json" });
        return res.end(JSON.stringify(labels ? { Id: c[1], Config: { Labels: labels } } : { message: "no such container" }));
      }
      const e = /^\/exec\/([^/]+)\/json$/.exec(url);
      if (req.method === "GET" && e) {
        const cid = execs[e[1] as string];
        res.writeHead(cid ? 200 : 404, { "content-type": "application/json" });
        return res.end(JSON.stringify(cid ? { ContainerID: cid } : {}));
      }
      seen.push({ method: req.method ?? "", url, body });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  upstream.on("upgrade", (req, socket) => {
    seen.push({ method: req.method ?? "", url: req.url ?? "", body: "upgrade" });
    socket.write("HTTP/1.1 101 UPGRADED\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n");
    socket.write("stream-data");
    socket.end();
  });
  await new Promise<void>((r) => upstream.listen(socketPath, r));
  guard = createGuard({
    runnerId: "r1",
    images: ["bibuwork-box:latest"],
    dataVolume: "bibu-data",
    mountMode: "volume",
    hostDataDir: "/data",
    boxUser: "1000:1000",
    networkPrefix: "bibu-net-",
    socketPath,
    token: TOKEN,
    log: () => undefined,
  });
  await new Promise<void>((r) => guard.listen(0, "127.0.0.1", r));
  port = (guard.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((r) => guard.close(() => r()));
  await new Promise<void>((r) => upstream.close(() => r()));
});

describe("Docker Wächter Server", () => {
  it("verlangt das Token", async () => {
    seen.length = 0;
    expect((await call("GET", "/_ping", undefined, null)).status).toBe(401);
    expect((await call("GET", "/_ping", undefined, "falsch-falsch-falsch-12")).status).toBe(401);
    expect(seen).toHaveLength(0);
    expect((await call("GET", "/_ping")).status).toBe(200);
    expect(seen.map((s) => s.url)).toEqual(["/_ping"]);
  });

  it("leitet nicht erlaubte Endpunkte nie weiter", async () => {
    seen.length = 0;
    for (const [m, p] of [
      ["POST", "/build?t=bibuwork-box:latest"],
      ["POST", "/containers/box1/attach"],
      ["PUT", "/containers/box1/archive?path=/"],
      ["POST", "/volumes/create"],
      ["GET", "/info"],
    ] as const) {
      expect((await call(m, p)).status).toBe(403);
    }
    expect(seen).toHaveLength(0);
  });

  it("kein Exec in fremde Container", async () => {
    seen.length = 0;
    expect((await call("POST", "/containers/postgres/exec", { Cmd: ["psql"] })).status).toBe(403);
    expect((await call("POST", "/containers/egress1/exec", { Cmd: ["sh"] })).status).toBe(403);
    expect((await call("POST", "/containers/postgres/stop")).status).toBe(403);
    expect((await call("DELETE", "/containers/postgres?force=true")).status).toBe(403);
    expect((await call("POST", "/exec/ex2/start", { Detach: false })).status).toBe(403);
    expect((await call("POST", "/containers/box1/exec", { Cmd: ["id"], User: "root" })).status).toBe(403);
    expect(seen).toHaveLength(0);
    expect((await call("POST", "/containers/box1/exec?Cmd=x&User=root", { Cmd: ["id"] })).status).toBe(200);
    expect(seen[0]?.url).toBe("/containers/box1/exec");
    expect(JSON.parse(seen[0]?.body ?? "{}")).toEqual({ Cmd: ["id"] });
  });

  it("schreibt Listenfilter auf den eigenen Runner um", async () => {
    seen.length = 0;
    await call("GET", `/containers/json?all=true&filters=${encodeURIComponent(JSON.stringify({ label: ["bibu.runner=fremd"] }))}`);
    const q = new URL(`http://x${seen[0]?.url ?? ""}`).searchParams;
    expect(JSON.parse(q.get("filters") ?? "{}")).toEqual({ label: ["bibu.runner=r1"] });
  });

  it("lehnt privilegierte Boxen ab und entfernt Query Parameter", async () => {
    seen.length = 0;
    const body = {
      Image: "bibuwork-box:latest",
      Cmd: ["sleep", "infinity"],
      User: "1000:1000",
      Labels: { "bibu.runner": "r1", "bibu.thread": "t1" },
      HostConfig: {
        Mounts: [{ Type: "volume", Source: "bibu-data", Target: "/workspace", VolumeOptions: { Subpath: "users/u/threads/t1" } }],
        Memory: 1,
        NanoCpus: 1,
        PidsLimit: 10,
        NetworkMode: "none",
        SecurityOpt: ["no-new-privileges"],
        CapDrop: ["ALL"],
        Privileged: true,
      },
    };
    expect((await call("POST", "/containers/create?name=bibu-box-a", body)).status).toBe(403);
    expect(seen).toHaveLength(0);
    body.HostConfig.Privileged = false;
    expect((await call("POST", "/containers/create?name=bibu-box-a&HostConfig=%7B%22Privileged%22%3Atrue%7D", body)).status).toBe(200);
    expect(seen[0]?.url).toBe("/containers/create?name=bibu-box-a");
    expect((await call("POST", "/containers/create?name=postgres", body)).status).toBe(403);
  });

  it("Exec Start per Upgrade nur für eigene Boxen", async () => {
    const run = (id: string) =>
      new Promise<string>((resolve) => {
        const s = connect(port, "127.0.0.1", () => {
          s.write(`POST /exec/${id}/start HTTP/1.1\r\nHost: x\r\nx-bibu-guard: ${TOKEN}\r\nConnection: Upgrade\r\nUpgrade: tcp\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n`);
        });
        let out = "";
        s.on("data", (c: Buffer) => (out += c.toString()));
        s.on("close", () => resolve(out));
        s.on("error", () => resolve(out));
      });
    seen.length = 0;
    expect(await run("ex2")).toMatch(/403/);
    expect(seen).toHaveLength(0);
    const ok = await run("ex1");
    expect(ok).toMatch(/101/);
    expect(ok).toMatch(/stream-data/);
    expect(seen[0]?.body).toBe("upgrade");
  });
});
