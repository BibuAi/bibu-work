import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { bootstrapRoles, createConnections, migrateAsOwner, urlFor, type Connections } from "../src/index";

export const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? "";
export const PASSWORDS = { owner: "test-owner-password-1", app: "test-app-password-12", system: "test-system-pass-123" };

export type TestDb = Connections & { name: string; adminUrl: string; ownerUrl: string; appUrl: string; systemUrl: string; drop: () => Promise<void> };

export async function createTestDatabase(): Promise<TestDb> {
  if (!ADMIN_URL) throw new Error("TEST_DATABASE_ADMIN_URL fehlt");
  const name = `bibu_test_${randomBytes(4).toString("hex")}`;
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => undefined });
  await admin.unsafe(`create database "${name}"`);
  await admin.end();
  const base = new URL(ADMIN_URL);
  base.pathname = `/${name}`;
  const adminUrl = base.toString();
  await bootstrapRoles(adminUrl, PASSWORDS);
  const ownerUrl = urlFor(adminUrl, "bibu_owner", PASSWORDS.owner);
  await migrateAsOwner(ownerUrl);
  const appUrl = urlFor(adminUrl, "bibu_app", PASSWORDS.app);
  const systemUrl = urlFor(adminUrl, "bibu_system", PASSWORDS.system);
  const conns = createConnections(appUrl, systemUrl, 6);
  return {
    ...conns,
    name,
    adminUrl,
    ownerUrl,
    appUrl,
    systemUrl,
    drop: async () => {
      await conns.appSql.end();
      await conns.sysSql.end();
      const a = postgres(ADMIN_URL, { max: 1, onnotice: () => undefined });
      await a.unsafe(`drop database if exists "${name}" with (force)`);
      await a.end();
    },
  };
}
