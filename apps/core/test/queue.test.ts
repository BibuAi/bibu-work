import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PgBoss } from "pg-boss";
import { ADMIN_URL, bootCoreEnv } from "./boot";
import type { TestDb } from "../../../packages/db/test/helpers";

describe.skipIf(!ADMIN_URL)("Warteschlange auf frischer Datenbank", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await bootCoreEnv();
  });
  afterAll(async () => {
    await t.drop();
  });

  it("System Rolle darf kein Schema in der Datenbank anlegen", async () => {
    const boss = new PgBoss({ connectionString: t.systemUrl, schema: "pgboss_neu", createSchema: true, supervise: false, schedule: false });
    boss.on("error", () => undefined);
    await expect(boss.start()).rejects.toThrow(/permission denied/);
    await boss.stop({ graceful: false }).catch(() => undefined);
  });

  it("Core startet pg-boss als System Rolle im vorbereiteten Schema", async () => {
    const { boss, startQueue, QUEUES } = await import("../src/queue");
    await startQueue();
    const id = await boss.send(QUEUES.agentRun, { jobId: "x" });
    expect(id).toBeTruthy();
    const [owner] = await t.sysSql<Array<{ owner: string }>>`select pg_get_userbyid(n.nspowner) as owner from pg_namespace n where n.nspname = 'pgboss'`;
    expect(owner?.owner).toBe("bibu_system");
    await boss.stop({ graceful: false });
  });
});
