import { and, asc, eq } from "drizzle-orm";
import { vaultItems } from "@bibu/db";
import type { VaultItemDTO } from "@bibu/shared";
import { decrypt, encrypt } from "../crypto";
import { db } from "../db";

// The vault keeps logins the Bots can type into a browser. They only ever see the names; the
// values go straight from here into the page.

type Row = typeof vaultItems.$inferSelect;

export function vaultDTO(r: Row): VaultItemDTO {
  return { id: r.id, name: r.name, url: r.url, username: r.username, updatedAt: r.updatedAt.toISOString() };
}

export async function listVault(userId: string): Promise<Row[]> {
  return db.select().from(vaultItems).where(eq(vaultItems.userId, userId)).orderBy(asc(vaultItems.name));
}

export async function saveVault(userId: string, input: { name: string; url: string | null; username: string | null; secret: string }): Promise<Row> {
  const values = { userId, name: input.name, url: input.url, username: input.username, secret: encrypt(input.secret), updatedAt: new Date() };
  const [row] = await db
    .insert(vaultItems)
    .values(values)
    .onConflictDoUpdate({ target: [vaultItems.userId, vaultItems.name], set: { url: values.url, username: values.username, secret: values.secret, updatedAt: values.updatedAt } })
    .returning();
  if (!row) throw new Error("Konnte nicht gespeichert werden");
  return row;
}

export async function deleteVault(userId: string, id: string): Promise<void> {
  await db.delete(vaultItems).where(and(eq(vaultItems.userId, userId), eq(vaultItems.id, id)));
}

/** The value to type: the user name or the secret of an entry, found by its name. */
export async function vaultValue(userId: string, name: string, field: "username" | "secret"): Promise<string | null> {
  const rows = await listVault(userId);
  const row = rows.find((r) => r.name.toLowerCase() === name.trim().toLowerCase());
  if (!row) return null;
  return field === "username" ? row.username : decrypt(row.secret);
}
