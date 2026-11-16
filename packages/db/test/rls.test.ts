import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { eq, sql } from "drizzle-orm";
import {
  auditLog,
  automations,
  chatgptTokens,
  files,
  inbox,
  jobCheckpoints,
  jobs,
  memories,
  messages,
  notifications,
  projects,
  skills,
  terminalLog,
  threads,
  usage,
  user,
  userSettings,
  withJobOwner,
  withUser,
  MissingUserScopeError,
} from "../src/index";
import { ADMIN_URL, createTestDatabase, type TestDb } from "./helpers";

async function failure(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (err) {
    return (err as { cause?: unknown }).cause ?? err;
  }
  throw new Error("Aufruf hätte scheitern müssen");
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const A = "user-a";
const B = "user-b";

async function seed(t: TestDb, uid: string) {
  return withUser(uid, async () => {
    const [p] = await t.db.insert(projects).values({ userId: uid, name: `Projekt ${uid}` }).returning();
    const [th] = await t.db.insert(threads).values({ userId: uid, projectId: p!.id, title: `Thread ${uid}` }).returning();
    const [j] = await t.db.insert(jobs).values({ userId: uid, threadId: th!.id, title: `Job ${uid}` }).returning();
    await t.db.insert(messages).values({ userId: uid, threadId: th!.id, jobId: j!.id, role: "user", parts: [{ type: "text", text: `geheim ${uid}` }] });
    await t.db.insert(jobCheckpoints).values({ userId: uid, jobId: j!.id, step: 1, summary: `cp ${uid}` });
    await t.db.insert(auditLog).values({ userId: uid, threadId: th!.id, jobId: j!.id, tool: "shell", category: "shell", permissionMode: "full", decision: "allow", status: "ok", input: { command: `ls ${uid}` } });
    await t.db.insert(usage).values({ userId: uid, threadId: th!.id, provider: "anthropic", model: "m", inputTokens: 10, outputTokens: 5, costUsd: 0.01 });
    await t.db.insert(memories).values({ userId: uid, text: `merke ${uid}` });
    await t.db.insert(files).values({ userId: uid, threadId: th!.id, name: "a.txt", root: `users/${uid}`, path: "a.txt", mediaType: "text/plain", size: 1, source: "upload" });
    await t.db.insert(inbox).values({ userId: uid, threadId: th!.id, text: `postfach ${uid}` });
    await t.db.insert(notifications).values({ userId: uid, kind: "done", title: "t", body: `b ${uid}` });
    await t.db.insert(terminalLog).values({ userId: uid, threadId: th!.id, toolCallId: "c", stream: "stdout", data: `out ${uid}` });
    await t.db.insert(automations).values({ userId: uid, kind: "webhook", name: `hook ${uid}`, config: {}, webhookToken: `tok-${uid}` });
    await t.db.insert(userSettings).values({ userId: uid });
    await t.db.insert(chatgptTokens).values({ userId: uid, accessTokenEnc: "x", refreshTokenEnc: "y", idTokenEnc: "z" });
    await t.db.insert(skills).values({ userId: uid, name: `skill-${uid}`, description: "d", source: "custom", instructions: `anleitung ${uid}` });
    return { project: p!, thread: th!, job: j! };
  });
}

describe.skipIf(!ADMIN_URL)("Row Level Security", () => {
  let t: TestDb;
  let a: Awaited<ReturnType<typeof seed>>;
  let b: Awaited<ReturnType<typeof seed>>;

  beforeAll(async () => {
    t = await createTestDatabase();
    await t.sysDb.insert(user).values([
      { id: A, name: "A", email: "a@example.com" },
      { id: B, name: "B", email: "b@example.com" },
    ]);
    a = await seed(t, A);
    b = await seed(t, B);
  });

  afterAll(async () => {
    await t?.drop();
  });

  const tables = { projects, threads, jobs, messages, jobCheckpoints, auditLog, usage, memories, files, inbox, notifications, terminalLog, automations, userSettings, chatgptTokens, skills };

  it("Nutzer A sieht in keiner Tabelle Zeilen von B", async () => {
    await withUser(A, async () => {
      for (const [name, table] of Object.entries(tables)) {
        const rows = (await t.db.select().from(table)) as Array<{ userId: string }>;
        expect(rows.length, name).toBeGreaterThan(0);
        expect(rows.every((r) => r.userId === A), name).toBe(true);
      }
      const users = await t.db.select().from(user);
      expect(users.map((u) => u.id)).toEqual([A]);
    });
  });

  it("Joins liefern keine fremden Zeilen", async () => {
    await withUser(A, async () => {
      const rows = await t.db.select({ text: messages.parts, title: threads.title }).from(messages).innerJoin(threads, eq(threads.id, messages.threadId));
      expect(rows.length).toBe(1);
      expect(rows[0]?.title).toBe(`Thread ${A}`);
      const byId = await t.db.select().from(messages).where(eq(messages.threadId, b.thread.id));
      expect(byId).toEqual([]);
      const sub = await t.db.select().from(threads).where(sql`exists (select 1 from messages m where m.thread_id = ${b.thread.id})`);
      expect(sub).toEqual([]);
    });
  });

  it("A kann Zeilen von B weder ändern noch löschen", async () => {
    await withUser(A, async () => {
      const upd = await t.db.update(threads).set({ title: "gekapert" }).where(eq(threads.id, b.thread.id)).returning();
      expect(upd).toEqual([]);
      const del = await t.db.delete(messages).where(eq(messages.threadId, b.thread.id)).returning();
      expect(del).toEqual([]);
      const delJob = await t.db.delete(jobs).where(eq(jobs.id, b.job.id)).returning();
      expect(delJob).toEqual([]);
    });
    await withUser(B, async () => {
      const [th] = await t.db.select().from(threads).where(eq(threads.id, b.thread.id));
      expect(th?.title).toBe(`Thread ${B}`);
      const ms = await t.db.select().from(messages).where(eq(messages.threadId, b.thread.id));
      expect(ms.length).toBe(1);
    });
  });

  it("A kann keine Zeilen im Namen von B anlegen oder umschreiben", async () => {
    await expect(withUser(A, () => t.db.insert(memories).values({ userId: B, text: "untergeschoben" }))).rejects.toThrow();
    await expect(withUser(A, () => t.db.insert(threads).values({ userId: B, title: "fremd" }))).rejects.toThrow();
    await expect(withUser(A, () => t.db.update(threads).set({ userId: B }).where(eq(threads.id, a.thread.id)))).rejects.toThrow();
  });

  it("ohne Nutzerkontext gibt es keinen Zugriff", async () => {
    expect(await failure(t.db.select().from(threads))).toBeInstanceOf(MissingUserScopeError);
    const raw = postgres(t.appUrl, { max: 1, onnotice: () => undefined });
    try {
      const rows = await raw`select count(*)::int as n from threads`;
      expect(rows[0]?.n).toBe(0);
      const msgs = await raw`select count(*)::int as n from messages`;
      expect(msgs[0]?.n).toBe(0);
    } finally {
      await raw.end();
    }
  });

  it("das Protokoll ist pro Nutzer getrennt und nur anhängbar", async () => {
    await withUser(A, async () => {
      const rows = await t.db.select().from(auditLog);
      expect(rows.length).toBe(1);
      expect(rows[0]?.userId).toBe(A);
      expect(message(await failure(t.db.update(auditLog).set({ status: "error" }).where(eq(auditLog.userId, A))))).toMatch(/permission denied/);
      expect(message(await failure(t.db.delete(auditLog).where(eq(auditLog.userId, A))))).toMatch(/permission denied/);
    });
  });

  it("Hintergrundjobs laufen nur im Kontext ihres Besitzers", async () => {
    const seenByA = await withJobOwner(t.sysDb, a.job.id, async (uid) => {
      expect(uid).toBe(A);
      const own = await t.db.select().from(messages);
      const foreign = await t.db.select().from(messages).where(eq(messages.threadId, b.thread.id));
      return { own: own.map((m) => m.userId), foreign: foreign.length };
    });
    expect(seenByA).toEqual({ own: [A], foreign: 0 });
    const seenByB = await withJobOwner(t.sysDb, b.job.id, async () => (await t.db.select().from(jobs)).map((j) => j.userId));
    expect(seenByB).toEqual([B]);
  });

  it("die App Rolle hat keine Sonderrechte", async () => {
    const raw = postgres(t.appUrl, { max: 1, onnotice: () => undefined });
    try {
      const [r] = await raw`select rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = current_user`;
      expect(r).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false });
      await expect(raw`set role bibu_system`).rejects.toThrow();
      await expect(raw`alter table threads disable row level security`).rejects.toThrow();
      await expect(raw`create table boese (id int)`).rejects.toThrow();
      await expect(raw`select * from session`).rejects.toThrow(/permission denied/);
    } finally {
      await raw.end();
    }
  });

  it("die System Rolle ist eng begrenzt", async () => {
    const raw = postgres(t.systemUrl, { max: 1, onnotice: () => undefined });
    try {
      const [r] = await raw`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`;
      expect(r).toEqual({ rolsuper: false, rolbypassrls: false });
      await expect(raw`select * from messages`).rejects.toThrow(/permission denied/);
      await expect(raw`select * from memories`).rejects.toThrow(/permission denied/);
      await expect(raw`delete from threads`).rejects.toThrow(/permission denied/);
      await expect(raw`update audit_log set status = 'x'`).rejects.toThrow(/permission denied/);
      const jobsSeen = await raw`select count(*)::int as n from jobs`;
      expect(jobsSeen[0]?.n).toBe(2);
    } finally {
      await raw.end();
    }
  });

  it("Löschen eines Nutzers entfernt seine Daten vollständig", async () => {
    await t.sysDb.insert(user).values({ id: "user-c", name: "C", email: "c@example.com" });
    await seed(t, "user-c");
    await t.sysDb.delete(user).where(eq(user.id, "user-c"));
    const raw = postgres(t.adminUrl, { max: 1, onnotice: () => undefined });
    try {
      const rest = await raw`select count(*)::int as n from messages where user_id = 'user-c'`;
      expect(rest[0]?.n).toBe(0);
    } finally {
      await raw.end();
    }
  });
});
