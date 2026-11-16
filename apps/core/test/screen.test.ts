import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decide } from "@bibu/shared";
import { ADMIN_URL, bootCoreEnv } from "./boot";
import type { TestDb } from "../../../packages/db/test/helpers";

const empty = { admin: {}, user: {}, thread: {}, approvedInThread: [] as string[] };
const hit = [{ rule: "screen.control" as const, detail: "start" }];

describe("Bildschirm Freigabe", () => {
  it("jede Sitzung fragt, auch wenn Nutzer oder Thread erlauben wollen", () => {
    expect(decide("screen", hit, empty).decision).toBe("ask");
    expect(decide("screen", hit, { ...empty, user: { "screen.control": "allow" } }).decision).toBe("ask");
    expect(decide("screen", hit, { ...empty, thread: { "screen.control": "allow" } }).decision).toBe("ask");
    expect(decide("screen", hit, { ...empty, admin: { "screen.control": "allow" } }).decision).toBe("ask");
    expect(decide("screen", hit, { ...empty, approvedInThread: ["screen.control"] }).decision).toBe("ask");
    expect(decide("screen", hit, { ...empty, admin: { "screen.control": "deny" } }).decision).toBe("deny");
    expect(decide("screen", hit, { ...empty, user: { "screen.control": "deny" } }).decision).toBe("deny");
  });
});

describe.skipIf(!ADMIN_URL)("Bildschirm Stufe nur mit Admin Freigabe", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await bootCoreEnv();
  });
  afterAll(async () => {
    await t.drop();
  });

  it("ohne Freischaltung gibt es weder Modus noch Werkzeug", async () => {
    const { user, userLimits } = await import("@bibu/db");
    const { withUser } = await import("../src/db");
    const screen = await import("../src/services/screen");
    const registry = await import("../src/tools/registry");
    await t.sysDb.insert(user).values({ id: "u-scr", name: "S", email: "s@test.local", emailVerified: true, role: "user" });
    await expect(withUser("u-scr", () => screen.assertScreenAllowed("u-scr"))).rejects.toBeInstanceOf(screen.ScreenForbiddenError);
    const off = await withUser("u-scr", () => registry.toolsForThread("u-scr", "screen", { screen: false }));
    expect(off.has("screen")).toBe(false);
    expect(off.has("shell")).toBe(true);
    await t.sysDb.insert(userLimits).values({ userId: "u-scr", screenAllowed: true });
    await expect(withUser("u-scr", () => screen.assertScreenAllowed("u-scr"))).resolves.toBeUndefined();
    const on = await withUser("u-scr", () => registry.toolsForThread("u-scr", "screen", { screen: true }));
    expect(on.has("screen")).toBe(true);
    const full = await withUser("u-scr", () => registry.toolsForThread("u-scr", "full", { screen: true }));
    expect(full.has("screen")).toBe(false);
  });

  it("Text und Tasten können keine Befehle einschleusen", async () => {
    const { xdo } = await import("../src/tools/builtin/screen");
    const typed = xdo({ action: "type", text: "a'; touch /tmp/x; echo '$(id)`id`", direction: "down", amount: 3 });
    expect(typeof typed).toBe("string");
    const echoed = execFileSync("bash", ["-c", String(typed).replace(/^xdotool type --delay 30 -- /, "printf %s ")], { encoding: "utf8" });
    expect(echoed).toBe("a'; touch /tmp/x; echo '$(id)`id`");
    expect(xdo({ action: "key", keys: "ctrl+l; rm -rf /", direction: "down", amount: 3 })).toEqual({ error: expect.any(String) });
    expect(xdo({ action: "key", keys: "ctrl+l Return", direction: "down", amount: 3 })).toBe("xdotool key -- ctrl+l Return");
    expect(xdo({ action: "scroll", x: 10, y: 20, direction: "up", amount: 2 })).toBe("xdotool mousemove 10 20 click --repeat 2 --delay 60 4");
  });
});
