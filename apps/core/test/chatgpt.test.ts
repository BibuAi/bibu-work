import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ADMIN_URL, bootCoreEnv } from "./boot";
import type { TestDb } from "../../../packages/db/test/helpers";

function jwt(payload: Record<string, unknown>): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "none" })}.${enc(payload)}.sig`;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const full = path.join(dir, n);
    return statSync(full).isDirectory() ? sources(full) : /\.(ts|tsx|mjs|js)$/.test(n) ? [full] : [];
  });
}

describe("Kein Zugriff auf die Codex Anmeldedatei", () => {
  it("weder Core noch Runner lesen auth.json oder CODEX_HOME", () => {
    const root = path.resolve(__dirname, "../..");
    const hits = [...sources(path.join(root, "core/src")), ...sources(path.join(root, "runner/src"))].filter((f) => /auth\.json|CODEX_HOME|\.codex[/\\]/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});

describe.skipIf(!ADMIN_URL)("Eigene ChatGPT Anmeldung", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await bootCoreEnv();
    const { user } = await import("@bibu/db");
    await t.sysDb.insert(user).values([
      { id: "u-gpt", name: "G", email: "g@test.local", emailVerified: true, role: "user" },
      { id: "u-alt", name: "A", email: "a@test.local", emailVerified: true, role: "user" },
    ]);
  });
  afterAll(async () => {
    await t.drop();
    vi.restoreAllMocks();
  });

  it("speichert Tokens nur verschlüsselt und als eigene Anmeldung", async () => {
    const auth = await import("../src/models/chatgpt/auth");
    const { withUser } = await import("../src/db");
    const access = jwt({ exp: Math.floor(Date.now() / 1000) + 3600, sub: "zugang-klartext-123" });
    const idToken = jwt({ email: "g@test.local", "https://api.openai.com/auth": { chatgpt_account_id: "acc-1", chatgpt_plan_type: "plus" } });
    await withUser("u-gpt", () => auth.saveTokens("u-gpt", { accessToken: access, refreshToken: "erneuerung-klartext-456", idToken }));
    const [raw] = await t.sysSql<Array<Record<string, unknown>>>`select * from chatgpt_tokens where user_id = 'u-gpt'`;
    const dump = JSON.stringify(raw);
    expect(dump).not.toContain("erneuerung-klartext-456");
    expect(dump).not.toContain(access);
    expect(raw?.source).toBe("device");
    const status = await withUser("u-gpt", () => auth.chatgptStatus("u-gpt"));
    expect(status).toMatchObject({ connected: true, needsReconnect: false });
    expect(JSON.stringify(status)).not.toContain("klartext");
    const got = await withUser("u-gpt", () => auth.getChatgptAccess("u-gpt"));
    expect(got.accessToken).toBe(access);
  });

  it("übernommene Anmeldungen werden weder genutzt noch erneuert", async () => {
    const auth = await import("../src/models/chatgpt/auth");
    const { withUser } = await import("../src/db");
    const { encrypt } = await import("../src/crypto");
    const { db } = await import("../src/db");
    const { chatgptTokens } = await import("@bibu/db");
    await withUser("u-alt", () =>
      db.insert(chatgptTokens).values({ userId: "u-alt", accessTokenEnc: encrypt(jwt({ exp: 1 })), refreshTokenEnc: encrypt("fremdes-refresh"), idTokenEnc: encrypt(jwt({})), expiresAt: new Date(Date.now() - 3600_000), source: "legacy" }),
    );
    await expect(withUser("u-alt", () => auth.getChatgptAccess("u-alt"))).rejects.toThrow(/Gerätecode/);
    expect(await withUser("u-alt", () => auth.chatgptStatus("u-alt"))).toMatchObject({ connected: false, needsReconnect: true });
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 503 }));
    await auth.refreshExpiringChatgptTokens();
    const sent = spy.mock.calls.map((c) => String((c[1] as RequestInit | undefined)?.body ?? ""));
    expect(sent.some((b) => b.includes("fremdes-refresh"))).toBe(false);
    expect(sent.some((b) => b.includes("erneuerung-klartext-456"))).toBe(true);
  });
});
