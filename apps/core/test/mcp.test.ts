import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_URL, bootCoreEnv } from "./boot";
import type { TestDb } from "../../../packages/db/test/helpers";

type Registry = typeof import("../src/services/mcp-registry");

let t: TestDb | null = null;
let r: Registry;

beforeAll(async () => {
  if (ADMIN_URL) t = await bootCoreEnv();
  else {
    process.env.DATABASE_URL = "postgres://x:x@127.0.0.1:1/x";
    process.env.DATABASE_SYSTEM_URL = "postgres://x:x@127.0.0.1:1/x";
    process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
    process.env.RUNNER_TOKEN = "test-runner-token";
    process.env.LOG_LEVEL = "silent";
  }
  r = await import("../src/services/mcp-registry");
});

afterAll(async () => {
  await t?.drop();
});

const raw = {
  type: "streamable-http",
  url: "https://{region}.example.com/mcp",
  variables: { region: { description: "Region", isRequired: true, default: "eu" } },
  headers: [
    { name: "Authorization", value: "Bearer {api_key}", isRequired: true, isSecret: true, description: "API Schlüssel" },
    { name: "X-Team", description: "Team", isRequired: false },
    { name: "X-Fixed", value: "1" },
  ],
};

describe("MCP Registry", () => {
  it("fragt nur nach Platzhaltern und freien Headern", () => {
    const inputs = r.remoteInputs(raw);
    expect(inputs.map((i) => i.key)).toEqual(["var:region", "var:api_key", "header:X-Team"]);
    expect(inputs.find((i) => i.key === "var:api_key")).toMatchObject({ secret: true, required: true });
  });

  it("setzt Werte ein, verlangt Pflichtfelder und lässt keine Header Injection zu", () => {
    const remote = { transport: "http" as const, url: raw.url, inputs: r.remoteInputs(raw) };
    expect(() => r.fillRemote(remote, raw, { "var:region": "eu" })).toThrow(/api_key fehlt/);
    const ok = r.fillRemote(remote, raw, { "var:region": "eu", "var:api_key": "geheim", "header:X-Team": "a\r\nX-Evil: 1" });
    expect(ok.url).toBe("https://eu.example.com/mcp");
    expect(ok.headers).toEqual({ Authorization: "Bearer geheim", "X-Fixed": "1" });
    const fileRemote = { type: "streamable-http", url: "{u}", variables: { u: { isRequired: true } } };
    expect(() => r.fillRemote({ transport: "http", url: "{u}", inputs: r.remoteInputs(fileRemote) }, fileRemote, { "var:u": "file:///etc/passwd" })).toThrow(/http/);
  });

  it("vergibt lesbare, freie Namen", () => {
    const e = { name: "com.notion/mcp", title: "", description: "", version: "", repository: null, website: null, remotes: [], localOnly: false };
    expect(r.installName(e, new Set())).toBe("notion");
    expect(r.installName(e, new Set(["notion"]))).toBe("notion-2");
    expect(r.installName({ ...e, name: "io.github.upstash/context7" }, new Set())).toBe("context7");
    expect(r.installName({ ...e, name: "com.cloudflare.mcp/mcp" }, new Set())).toBe("cloudflare");
    expect(r.baseName("com.atlassian/atlassian-mcp-server")).toBe("atlassian-mcp-server");
  });
});

describe.skipIf(!ADMIN_URL)("MCP Anmeldung", () => {
  it("nimmt den Rückruf nur mit passendem State des eigenen Servers an und speichert Tokens verschlüsselt", async () => {
    const { user, mcpServers } = await import("@bibu/db");
    const { eq } = await import("drizzle-orm");
    const { withUser } = await import("../src/db");
    const { McpOAuthProvider } = await import("../src/services/mcp-oauth");
    const mcp = await import("../src/services/mcp");
    const db = t as TestDb;
    await db.sysDb.insert(user).values([
      { id: "u-m1", name: "M1", email: "m1@test.local", emailVerified: true, role: "user" },
      { id: "u-m2", name: "M2", email: "m2@test.local", emailVerified: true, role: "user" },
    ]);
    const [s] = await withUser("u-m1", () => db.db.insert(mcpServers).values({ userId: "u-m1", name: "notion", url: "https://mcp.example.invalid/mcp" }).returning());
    if (!s) throw new Error("kein Server");
    const p = new McpOAuthProvider(s.id, "u-m1", null);
    const state = await withUser("u-m1", () => p.state());
    expect(state.startsWith(`${s.id}.`)).toBe(true);
    await withUser("u-m1", () => p.saveCodeVerifier("verifier-123"));
    await expect(withUser("u-m1", () => mcp.finishMcpOAuth("u-m1", `${s.id}.falsch`, "code"))).rejects.toBeInstanceOf(mcp.McpOAuthError);
    await expect(withUser("u-m2", () => mcp.finishMcpOAuth("u-m2", state, "code"))).rejects.toBeInstanceOf(mcp.McpOAuthError);
    await expect(withUser("u-m1", () => mcp.finishMcpOAuth("u-m1", "ohne-punkt", "code"))).rejects.toBeInstanceOf(mcp.McpOAuthError);
    await withUser("u-m1", () => p.saveTokens({ access_token: "ACCESS-SECRET-1", token_type: "Bearer", refresh_token: "REFRESH-SECRET-1" }));
    const [row] = await withUser("u-m1", () => db.db.select().from(mcpServers).where(eq(mcpServers.id, s.id)));
    expect(row?.oauthEnc).toBeTruthy();
    expect(row?.oauthEnc).not.toContain("ACCESS-SECRET-1");
    expect(row?.oauthEnc).not.toContain("REFRESH-SECRET-1");
    const again = new McpOAuthProvider(s.id, "u-m1", row?.oauthEnc ?? null);
    expect(again.tokens()?.access_token).toBe("ACCESS-SECRET-1");
    expect(again.hasTokens).toBe(true);
    await expect(withUser("u-m1", () => mcp.finishMcpOAuth("u-m1", state, "code"))).rejects.toBeInstanceOf(mcp.McpOAuthError);
  });
});
