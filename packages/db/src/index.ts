import { fileURLToPath } from "node:url";
import path from "node:path";
import { existsSync } from "node:fs";
import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { schema } from "./schema";

export * from "./schema";
export { schema };
export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(url: string): { db: Db; sql: postgres.Sql } {
  const sql = postgres(url, { max: 10, onnotice: () => undefined });
  const db = drizzle(sql, { schema });
  return { db, sql };
}

export function resolveMigrationsFolder(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(process.cwd(), "migrations"),
    path.resolve(process.cwd(), "../../packages/db/migrations"),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations"),
  ].filter((c): c is string => Boolean(c));
  const found = candidates.find((c) => existsSync(path.join(c, "meta", "_journal.json")));
  if (!found) throw new Error(`Migrationsordner nicht gefunden: ${candidates.join(", ")}`);
  return found;
}

export async function runMigrations(url: string): Promise<void> {
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await migrate(drizzle(sql), { migrationsFolder: resolveMigrationsFolder() });
  } finally {
    await sql.end();
  }
}
