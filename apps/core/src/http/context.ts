import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { withUser } from "@bibu/db";
import { sessionUser, type SessionUser } from "../auth";
import { userForToken } from "../services/tokens";

export type AppEnv = { Variables: { user: SessionUser } };

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const bearer = /^Bearer\s+(bibu_pat_\S+)$/.exec(c.req.header("authorization") ?? "")?.[1];
  const u = bearer ? await userForToken(bearer, "api") : await sessionUser(c.req.raw.headers);
  if (!u) throw new HTTPException(401, { message: "Nicht angemeldet" });
  c.set("user", u);
  await withUser(u.id, () => next());
});

export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("user").role !== "admin") throw new HTTPException(403, { message: "Nur für Admins" });
  await next();
});

export function router() {
  return new Hono<AppEnv>();
}

export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HTTPException(400, { message: "Ungültiges JSON" });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HTTPException(400, { message: parsed.error.issues.map((i) => `${i.path.join(".") || "eingabe"}: ${i.message}`).join("; ") });
  }
  return parsed.data;
}

export function notFound(what = "Eintrag"): never {
  throw new HTTPException(404, { message: `${what} nicht gefunden` });
}

export function bad(message: string): never {
  throw new HTTPException(400, { message });
}
