import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { apiTokens, user } from "@bibu/db";
import type { ApiTokenDTO } from "@bibu/shared";
import { db, sysDb } from "../db";

// Tokens let scripts use the API (Authorization: Bearer bibu_...) and calendars read the feed of
// the routines. The token is shown once; only its hash is stored.

type Row = typeof apiTokens.$inferSelect;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function tokenDTO(r: Row): ApiTokenDTO {
  return { id: r.id, name: r.name, scope: r.scope, lastUsedAt: r.lastUsedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() };
}

export async function listTokens(userId: string): Promise<Row[]> {
  return db.select().from(apiTokens).where(eq(apiTokens.userId, userId)).orderBy(desc(apiTokens.createdAt));
}

export async function createToken(userId: string, name: string, scope: "api" | "ical"): Promise<{ row: Row; token: string }> {
  const token = `bibu_${scope === "ical" ? "cal" : "pat"}_${randomBytes(24).toString("base64url")}`;
  const [row] = await db.insert(apiTokens).values({ userId, name, scope, tokenHash: hash(token) }).returning();
  if (!row) throw new Error("Token konnte nicht angelegt werden");
  return { row, token };
}

export async function deleteToken(userId: string, id: string): Promise<void> {
  await db.delete(apiTokens).where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, id)));
}

/** The user a token belongs to, if it is valid for this use. */
export async function userForToken(token: string, scope: "api" | "ical"): Promise<{ id: string; name: string; email: string; role: "admin" | "user" } | null> {
  if (!token.startsWith("bibu_")) return null;
  const [row] = await sysDb.select().from(apiTokens).where(eq(apiTokens.tokenHash, hash(token)));
  if (!row || row.scope !== scope) return null;
  const [u] = await sysDb.select().from(user).where(eq(user.id, row.userId));
  if (!u || (u as { disabled?: boolean }).disabled) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) await sysDb.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id));
  return { id: u.id, name: u.name, email: u.email, role: (u as { role?: string }).role === "admin" ? "admin" : "user" };
}
