import { bootstrapRoles, migrateAsOwner, urlFor } from "@bibu/db";

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} fehlt`);
  return v;
}

async function main(): Promise<void> {
  const adminUrl = required("DATABASE_ADMIN_URL");
  const passwords = { owner: required("DB_OWNER_PASSWORD"), app: required("DB_APP_PASSWORD"), system: required("DB_SYSTEM_PASSWORD") };
  await bootstrapRoles(adminUrl, passwords);
  await migrateAsOwner(urlFor(adminUrl, "bibu_owner", passwords.owner));
  process.stdout.write(`${JSON.stringify({ level: 30, service: "migrate", msg: "Rollen und Migrationen aktuell" })}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  process.exit(1);
});
