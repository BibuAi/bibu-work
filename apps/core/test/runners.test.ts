import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RunnerInfo } from "@bibu/shared";
import { ADMIN_URL, bootCoreEnv } from "./boot";
import type { TestDb } from "../../../packages/db/test/helpers";

type Hub = typeof import("../src/runner/hub");
type Delegate = typeof import("../src/agent/delegate");
type Registry = typeof import("../src/tools/registry");

let t: TestDb | null = null;
let hub: Hub;
let d: Delegate;
let registry: Registry;

beforeAll(async () => {
  if (ADMIN_URL) t = await bootCoreEnv();
  else {
    process.env.DATABASE_URL = "postgres://x:x@127.0.0.1:1/x";
    process.env.DATABASE_SYSTEM_URL = "postgres://x:x@127.0.0.1:1/x";
    process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
    process.env.RUNNER_TOKEN = "test-runner-token";
    process.env.LOG_LEVEL = "silent";
  }
  hub = await import("../src/runner/hub");
  d = await import("../src/agent/delegate");
  registry = await import("../src/tools/registry");
});

afterAll(async () => {
  await t?.drop();
});

const info = (id: string, labels: string[], capabilities = ["docker", "fs"]): RunnerInfo => ({ id, name: id, labels, capabilities, version: "t" });

describe("Runner Auswahl", () => {

  const pool = () => [
    { info: info("cloud-a", ["cloud"]), load: 3 },
    { info: info("cloud-b", ["cloud"]), load: 1 },
    { info: info("home", ["home"]), load: 0 },
    { info: info("privat-1", ["privat", "home"]), load: 0 },
    { info: info("gui", ["cloud"], ["docker", "fs", "screen"]), load: 9 },
  ];

  it("private Threads landen nur auf privat Runnern und umgekehrt", () => {
    expect(hub.selectRunner(pool(), { privat: true })?.info.id).toBe("privat-1");
    expect(hub.selectRunner(pool(), { labels: ["privat"] })?.info.id).toBe("privat-1");
    expect(hub.selectRunner(pool(), { labels: ["home"] })?.info.id).toBe("home");
    expect(hub.selectRunner(pool(), { labels: ["home"], privat: true })?.info.id).toBe("privat-1");
    expect(hub.selectRunner(pool().filter((r) => !r.info.labels.includes("privat")), { privat: true })).toBeNull();
    expect(hub.selectRunner(pool().filter((r) => r.info.labels.includes("privat")), {})).toBeNull();
  });

  it("wählt nach Labels, Fähigkeiten und geringster Last", () => {
    expect(hub.selectRunner(pool(), { labels: ["cloud"] })?.info.id).toBe("cloud-b");
    expect(hub.selectRunner(pool(), { capabilities: ["screen"] })?.info.id).toBe("gui");
    expect(hub.selectRunner(pool(), { labels: ["cloud", "gpu"] })).toBeNull();
  });
});

describe("Skript Parameter", () => {

  it("Parameter können keine Befehle einschleusen", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bibu-inject-"));
    const marker = path.join(dir, "pwn").split(path.sep).join("/");
    const evil = `x'; touch ${marker}; echo '$(touch ${marker})\`touch ${marker}\``;
    const script = d.scriptWithParams('printf "%s" "$BIBU_PARAM_BETREFF"', { betreff: evil, "bad key": "y" });
    const out = execFileSync("bash", ["-c", script], { encoding: "utf8" });
    expect(out).toBe(evil);
    expect(existsSync(marker)).toBe(false);
    expect(script).not.toContain("bad key");
  });

  it("liest nur die Standardausgabe als Zusammenfassung", () => {
    expect(d.stdoutOf("exit_code: 0\n\nstdout:\nSumme 12\n\nstderr:\nwarn")).toBe("Summe 12");
    expect(d.stdoutOf("exit_code: 0")).toBe("");
  });
});

describe.skipIf(!ADMIN_URL)("Runner Anmeldung und private Werkzeuge", () => {
  const db = () => (t as TestDb).sysDb;

  it("verwaltete Runner brauchen ihr eigenes Token, gesperrte kommen nicht rein", async () => {
    const { runners } = await import("@bibu/db");
    const { eq } = await import("drizzle-orm");
    const token = hub.newRunnerToken();
    await db().insert(runners).values({ id: "fern", name: "Fern", labels: ["cloud"], managed: true, tokenHash: hub.hashRunnerToken(token) });
    const ok = await hub.authenticateRunner(token, info("fern", ["privat"]));
    expect(ok).toEqual({ ok: true, labels: ["cloud"], managed: true });
    expect((await hub.authenticateRunner(process.env.RUNNER_TOKEN as string, info("fern", ["cloud"]))).ok).toBe(false);
    expect((await hub.authenticateRunner(`${token}x`, info("fern", ["cloud"]))).ok).toBe(false);
    await db().update(runners).set({ blocked: true }).where(eq(runners.id, "fern"));
    expect(await hub.authenticateRunner(token, info("fern", ["cloud"]))).toMatchObject({ ok: false, reason: "blocked" });
    expect((await hub.authenticateRunner(token, info("anders", ["cloud"]))).ok).toBe(false);
    expect(await hub.authenticateRunner(process.env.RUNNER_TOKEN as string, info("lokal", ["home"]))).toEqual({ ok: true, labels: ["home"], managed: false });
  });

  it("private Threads bekommen keine Web, Browser, MCP oder Mail Werkzeuge", async () => {
    const { withUser } = await import("../src/db");
    const { user } = await import("@bibu/db");
    await db().insert(user).values({ id: "u-priv", name: "P", email: "p@test.local", emailVerified: true, role: "user" });
    const open = await withUser("u-priv", () => registry.toolsForThread("u-priv", "browser"));
    const privat = await withUser("u-priv", () => registry.toolsForThread("u-priv", "browser", { privat: true }));
    for (const name of ["web_fetch", "web_search", "browser", "send_email"]) {
      expect(open.has(name)).toBe(true);
      expect(privat.has(name)).toBe(false);
    }
    expect(privat.has("read_file")).toBe(true);
  });

  it("Mail senden braucht immer eine Freigabe", async () => {
    const { sendEmailTool } = await import("../src/tools/builtin/mail");
    const { decide } = await import("@bibu/shared");
    const hits = sendEmailTool.classify?.({ to: "a@b.de", subject: "x", text: "y" }, {} as never) ?? [];
    expect(decide("send_email", hits, { admin: {}, user: {}, thread: {}, approvedInThread: [] }).decision).toBe("ask");
  });
});
