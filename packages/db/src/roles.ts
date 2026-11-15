import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { resolveMigrationsFolder } from "./migrations-folder";

export const ROLES = { owner: "bibu_owner", app: "bibu_app", system: "bibu_system" } as const;

export type RolePasswords = { owner: string; app: string; system: string };

export function urlFor(base: string, user: string, password: string): string {
  const u = new URL(base);
  u.username = encodeURIComponent(user);
  u.password = encodeURIComponent(password);
  return u.toString();
}

function literal(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function ident(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export async function bootstrapRoles(adminUrl: string, passwords: RolePasswords): Promise<void> {
  for (const [k, v] of Object.entries(passwords)) if (!v || v.length < 12) throw new Error(`Passwort für Rolle ${k} fehlt oder ist kürzer als 12 Zeichen`);
  const sql = postgres(adminUrl, { max: 1, onnotice: () => undefined });
  try {
    const [{ db }] = (await sql`select current_database() as db`) as unknown as [{ db: string }];
    for (const [key, role] of Object.entries(ROLES)) {
      const pw = passwords[key as keyof RolePasswords];
      await sql.unsafe(`do $$ begin if not exists (select 1 from pg_roles where rolname = ${literal(role)}) then create role ${ident(role)} login; end if; end $$`);
      await sql.unsafe(`alter role ${ident(role)} with login nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit password ${literal(pw)}`);
      await sql.unsafe(`grant connect on database ${ident(db)} to ${ident(role)}`);
    }
    await sql.unsafe(`revoke all on database ${ident(db)} from public`);
    await sql.unsafe(`grant connect on database ${ident(db)} to ${ident(ROLES.owner)}, ${ident(ROLES.app)}, ${ident(ROLES.system)}`);
    await sql.unsafe(`grant create on database ${ident(db)} to ${ident(ROLES.owner)}`);
    await sql.unsafe(`alter schema public owner to ${ident(ROLES.owner)}`);
    await sql.unsafe(`revoke create on schema public from public`);
    await sql.unsafe(`create schema if not exists drizzle authorization ${ident(ROLES.owner)}`);
    await sql.unsafe(`alter schema drizzle owner to ${ident(ROLES.owner)}`);
    await sql.unsafe(`create schema if not exists pgboss authorization ${ident(ROLES.system)}`);
    await sql.unsafe(`alter schema pgboss owner to ${ident(ROLES.system)}`);
    await sql.unsafe(`revoke all on schema pgboss from public`);
    await sql.unsafe(`revoke all on schema drizzle from public`);
    const owned = (await sql`
      select n.nspname as schema, c.relname as name, c.relkind as kind
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'drizzle', 'pgboss') and c.relkind in ('r', 'S', 'v', 'p')
        and not (c.relkind = 'S' and exists (select 1 from pg_depend d where d.objid = c.oid and d.classid = 'pg_class'::regclass and d.deptype in ('a', 'i')))
    `) as unknown as Array<{ schema: string; name: string; kind: string }>;
    for (const o of owned) {
      const target = o.schema === "pgboss" ? ROLES.system : ROLES.owner;
      const kw = o.kind === "S" ? "sequence" : o.kind === "v" ? "view" : "table";
      await sql.unsafe(`alter ${kw} ${ident(o.schema)}.${ident(o.name)} owner to ${ident(target)}`);
    }
    const fns = (await sql`
      select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'pgboss')
    `) as unknown as Array<{ sig: string }>;
    for (const f of fns) {
      const target = f.sig.startsWith("pgboss.") ? ROLES.system : ROLES.owner;
      await sql.unsafe(`alter function ${f.sig} owner to ${ident(target)}`);
    }
    const types = (await sql`
      select n.nspname as schema, t.typname as name from pg_type t join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'pgboss' and t.typtype = 'e'
    `) as unknown as Array<{ schema: string; name: string }>;
    for (const t of types) await sql.unsafe(`alter type ${ident(t.schema)}.${ident(t.name)} owner to ${ident(ROLES.system)}`);
  } finally {
    await sql.end();
  }
}

export async function migrateAsOwner(ownerUrl: string): Promise<void> {
  const sql = postgres(ownerUrl, { max: 1, onnotice: () => undefined });
  try {
    const [{ user }] = (await sql`select current_user as user`) as unknown as [{ user: string }];
    if (user !== ROLES.owner) throw new Error(`Migrationen müssen als ${ROLES.owner} laufen, nicht als ${user}`);
    await migrate(drizzle(sql), { migrationsFolder: resolveMigrationsFolder(), migrationsSchema: "drizzle" });
  } finally {
    await sql.end();
  }
}
