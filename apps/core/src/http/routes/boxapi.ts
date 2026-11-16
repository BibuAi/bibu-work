import { Hono } from "hono";
import { z } from "zod";
import { withUser } from "../../db";
import { env } from "../../env";
import { assertNotKilled } from "../../services/killswitch";
import { notify } from "../../services/notify";
import { boxTokenKey, signBoxToken, verifyBoxToken, type BoxClaims } from "../../services/boxtoken";

const key = boxTokenKey(env.BETTER_AUTH_SECRET);
const usage = new Map<string, { count: number; resetAt: number }>();
const LIMIT_PER_MINUTE = 30;

export function boxRunEnv(threadId: string, userId: string, timeoutSec: number): Record<string, string> {
  return { BIBU_RUN_TOKEN: signBoxToken(key, { threadId, userId, exp: Date.now() + (timeoutSec + 60) * 1000 }) };
}

type BoxEnv = { Variables: { claims: BoxClaims } };

export const boxApi = new Hono<BoxEnv>();

export function boxApiApp(): Hono {
  const app = new Hono();
  app.route("/box-api", boxApi);
  app.notFound((c) => c.json({ error: "Nicht gefunden" }, 404));
  app.onError((err, c) => c.json({ error: err.message }, (err as { name?: string }).name === "KillSwitchError" ? 423 : 500));
  return app;
}

boxApi.use("*", async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const claims = token ? verifyBoxToken(key, token) : null;
  if (!claims) return c.json({ error: "Ungültiges oder abgelaufenes Lauf Token" }, 401);
  const now = Date.now();
  const u = usage.get(token);
  if (!u || u.resetAt <= now) usage.set(token, { count: 1, resetAt: now + 60_000 });
  else if (++u.count > LIMIT_PER_MINUTE) return c.json({ error: "Zu viele Aufrufe" }, 429);
  if (usage.size > 5000) for (const [k, v] of usage) if (v.resetAt <= now) usage.delete(k);
  c.set("claims", claims);
  await next();
});

boxApi.get("/whoami", (c) => {
  const cl = c.get("claims");
  return c.json({ threadId: cl.threadId, expiresAt: new Date(cl.exp).toISOString() });
});

boxApi.post("/notify", async (c) => {
  const cl = c.get("claims");
  await assertNotKilled(cl.userId);
  const parsed = z.object({ text: z.string().trim().min(1).max(500) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "text fehlt oder ist zu lang" }, 400);
  await withUser(cl.userId, () => notify({ userId: cl.userId, kind: "update", title: "Nachricht aus der Box", body: parsed.data.text, threadId: cl.threadId }));
  return c.json({ ok: true });
});
