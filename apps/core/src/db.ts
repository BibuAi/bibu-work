import { createConnections } from "@bibu/db";
import { env } from "./env";

export const { db, sysDb, appSql, sysSql } = createConnections(env.DATABASE_URL, env.DATABASE_SYSTEM_URL, 24);
export { withUser } from "@bibu/db";
