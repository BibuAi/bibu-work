import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

export type BoxClaims = { threadId: string; userId: string; exp: number };

function b64(buf: Buffer | string): string {
  return Buffer.from(buf).toString("base64url");
}

export function boxTokenKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "bibu-box-token", "box-run-token-v1", 32));
}

export function signBoxToken(key: Buffer, claims: BoxClaims): string {
  const body = b64(JSON.stringify({ t: claims.threadId, u: claims.userId, e: claims.exp }));
  return `${body}.${b64(createHmac("sha256", key).update(body).digest())}`;
}

export function verifyBoxToken(key: Buffer, token: string, now = Date.now()): BoxClaims | null {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const want = createHmac("sha256", key).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { t?: unknown; u?: unknown; e?: unknown };
    if (typeof c.t !== "string" || typeof c.u !== "string" || typeof c.e !== "number") return null;
    if (c.e <= now) return null;
    return { threadId: c.t, userId: c.u, exp: c.e };
  } catch {
    return null;
  }
}
