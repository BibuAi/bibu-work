import { describe, expect, it } from "vitest";
import { boxTokenKey, signBoxToken, verifyBoxToken } from "../src/services/boxtoken";

const key = boxTokenKey("ein-langes-test-geheimnis-123456");

describe("Lauf Token der Box", () => {
  it("gilt für genau einen Thread und Nutzer bis zum Ablauf", () => {
    const t = signBoxToken(key, { threadId: "t1", userId: "u1", exp: Date.now() + 60_000 });
    expect(verifyBoxToken(key, t)).toMatchObject({ threadId: "t1", userId: "u1" });
    expect(verifyBoxToken(key, t, Date.now() + 61_000)).toBeNull();
  });

  it("lässt sich nicht verändern oder mit anderem Schlüssel prüfen", () => {
    const t = signBoxToken(key, { threadId: "t1", userId: "u1", exp: Date.now() + 60_000 });
    const [, sig] = t.split(".");
    const forged = `${Buffer.from(JSON.stringify({ t: "t2", u: "u2", e: Date.now() + 60_000 })).toString("base64url")}.${sig}`;
    expect(verifyBoxToken(key, forged)).toBeNull();
    expect(verifyBoxToken(boxTokenKey("ein-anderes-geheimnis-abcdefgh"), t)).toBeNull();
    expect(verifyBoxToken(key, `${t}.x`)).toBeNull();
    expect(verifyBoxToken(key, "")).toBeNull();
  });

  it("leitet einen eigenen Schlüssel ab statt das Auth Geheimnis zu nutzen", () => {
    expect(boxTokenKey("x".repeat(32)).equals(Buffer.from("x".repeat(32)))).toBe(false);
  });
});
