import { AsyncLocalStorage } from "node:async_hooks";
import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { eq as eqId } from "drizzle-orm";
import { schema } from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

type Scope = { userId: string };

export const userScope = new AsyncLocalStorage<Scope>();

export class MissingUserScopeError extends Error {
  constructor() {
    super("Datenbankzugriff ohne Nutzerkontext");
  }
}

export function withUser<T>(userId: string, fn: () => PromiseLike<T> | T): Promise<T> {
  if (!userId) throw new MissingUserScopeError();
  return userScope.run({ userId }, async () => await fn());
}

export function currentUserId(): string | null {
  return userScope.getStore()?.userId ?? null;
}

function requireUser(): string {
  const s = userScope.getStore();
  if (!s?.userId) throw new MissingUserScopeError();
  return s.userId;
}

type Tx = postgres.TransactionSql;

async function setUser(t: Tx, userId: string): Promise<void> {
  await t.unsafe("select set_config('app.user_id', $1, true)", [userId]);
}

function scopedClient(sql: postgres.Sql) {
  const begin = <T>(userId: string, fn: (t: Tx) => Promise<T>): Promise<T> =>
    sql.begin(async (t) => {
      await setUser(t, userId);
      return fn(t);
    }) as Promise<T>;
  return {
    options: sql.options,
    unsafe(query: string, params?: unknown[], opts?: postgres.UnsafeQueryOptions) {
      const userId = requireUser();
      const run = (values: boolean): Promise<unknown> =>
        begin(userId, async (t) => {
          const q = t.unsafe(query, params as postgres.ParameterOrJSON<never>[], opts);
          return values ? q.values() : q;
        });
      return {
        then<A, B>(onOk?: ((v: unknown) => A | PromiseLike<A>) | null, onErr?: ((e: unknown) => B | PromiseLike<B>) | null) {
          return run(false).then(onOk, onErr);
        },
        catch<B>(onErr?: ((e: unknown) => B | PromiseLike<B>) | null) {
          return run(false).catch(onErr);
        },
        values() {
          return run(true);
        },
      };
    },
    begin<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
      return begin(requireUser(), fn);
    },
  };
}

export type Connections = { db: Db; sysDb: Db; appSql: postgres.Sql; sysSql: postgres.Sql };

export function createConnections(appUrl: string, systemUrl: string, max = 20): Connections {
  const appSql = postgres(appUrl, { max, onnotice: () => undefined });
  const sysSql = postgres(systemUrl, { max: Math.max(4, Math.floor(max / 2)), onnotice: () => undefined });
  const db = drizzle(scopedClient(appSql) as unknown as postgres.Sql, { schema });
  const sysDb = drizzle(sysSql, { schema });
  return { db, sysDb, appSql, sysSql };
}

export async function withJobOwner<T>(sysDb: Db, jobId: string, fn: (userId: string) => Promise<T>): Promise<T | null> {
  const [job] = await sysDb.select({ userId: schema.jobs.userId }).from(schema.jobs).where(eqId(schema.jobs.id, jobId));
  if (!job) return null;
  return withUser(job.userId, () => fn(job.userId));
}
