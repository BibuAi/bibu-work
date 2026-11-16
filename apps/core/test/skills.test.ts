import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_URL, bootCoreEnv } from "./boot";
import type { TestDb } from "../../../packages/db/test/helpers";

type Skills = typeof import("../src/services/skills");

let t: TestDb | null = null;
let s: Skills;

beforeAll(async () => {
  if (ADMIN_URL) t = await bootCoreEnv();
  else {
    process.env.DATABASE_URL = "postgres://x:x@127.0.0.1:1/x";
    process.env.DATABASE_SYSTEM_URL = "postgres://x:x@127.0.0.1:1/x";
    process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
    process.env.RUNNER_TOKEN = "test-runner-token";
    process.env.LOG_LEVEL = "silent";
  }
  s = await import("../src/services/skills");
});

afterAll(async () => {
  await t?.drop();
});

const b64 = (text: string) => Buffer.from(text).toString("base64");

describe("Skill Inhalte", () => {
  it("liest den Kopf von SKILL.md mit Anführungszeichen und Blöcken", () => {
    const a = s.parseFrontmatter('---\nname: pdf\ndescription: "Arbeitet mit PDF: lesen, füllen"\nlicense: MIT\n---\n\n# PDF\nText');
    expect(a.meta).toMatchObject({ name: "pdf", description: "Arbeitet mit PDF: lesen, füllen", license: "MIT" });
    expect(a.body).toBe("# PDF\nText");
    const b = s.parseFrontmatter("\uFEFF---\r\nname: x\r\ndescription: >\r\n  erste Zeile\r\n  zweite Zeile\r\nmetadata:\r\n  k: v\r\n---\r\nRumpf");
    expect(b.meta.description).toBe("erste Zeile zweite Zeile");
    expect(b.meta.name).toBe("x");
    expect(b.body).toBe("Rumpf");
    expect(s.parseFrontmatter("nur Text").meta).toEqual({});
  });

  it("lässt keine Pfade aus dem Skill Ordner heraus", () => {
    for (const bad of ["../x", "a/../../b", "/etc/passwd", "C:/win", "a\\b", "", "a//b", "./a", "a/./b", "x\0y", "a/b/c/d/e/f/g/h/i"]) expect(s.safeSkillPath(bad), bad).toBeNull();
    expect(s.safeSkillPath("scripts/run.py")).toBe("scripts/run.py");
    expect(s.safeSkillPath(".env.example")).toBe(".env.example");
  });

  it("prüft Name, Beschreibung, Pfade und Größen jedes Bundles", () => {
    const ok = { name: "Mein-Skill", description: "d", instructions: "tu was", files: [{ path: "ref/a.md", size: 0, data: b64("a") }] };
    expect(s.validateBundle(ok)).toMatchObject({ name: "mein-skill", files: [{ path: "ref/a.md", size: 1 }] });
    expect(() => s.validateBundle({ ...ok, name: "../böse" })).toThrow(s.SkillError);
    expect(() => s.validateBundle({ ...ok, description: " " })).toThrow(s.SkillError);
    expect(() => s.validateBundle({ ...ok, instructions: "" })).toThrow(s.SkillError);
    expect(() => s.validateBundle({ ...ok, files: [{ path: "../../etc/cron.d/x", size: 1, data: b64("x") }] })).toThrow(/Unzulässiger Dateipfad/);
    expect(() => s.validateBundle({ ...ok, files: [{ path: "SKILL.md", size: 1, data: b64("x") }] })).toThrow(s.SkillError);
    const big = Buffer.alloc(s.SKILL_LIMITS.fileBytes + 1).toString("base64");
    expect(() => s.validateBundle({ ...ok, files: [{ path: "big.bin", size: 1, data: big }] })).toThrow(/größer/);
    const chunk = Buffer.alloc(s.SKILL_LIMITS.fileBytes).toString("base64");
    const many = Array.from({ length: 5 }, (_, i) => ({ path: `f${i}`, size: 1, data: chunk }));
    expect(() => s.validateBundle({ ...ok, files: many })).toThrow(/MB/);
    const lots = Array.from({ length: s.SKILL_LIMITS.files + 1 }, (_, i) => ({ path: `f${i}`, size: 1, data: b64("x") }));
    expect(() => s.validateBundle({ ...ok, files: lots })).toThrow(/Dateien/);
  });

  it("erkennt GitHub Angaben und weist kaputte ab", () => {
    expect(s.parseGithubRef("anthropics/skills/pdf")).toEqual({ owner: "anthropics", repo: "skills", branch: null, dir: null, skillId: "pdf" });
    expect(s.parseGithubRef("https://github.com/acme/tools")).toEqual({ owner: "acme", repo: "tools", branch: null, dir: null, skillId: null });
    expect(s.parseGithubRef("https://github.com/acme/tools/tree/main/skills/rechnung")).toEqual({ owner: "acme", repo: "tools", branch: "main", dir: "skills/rechnung", skillId: null });
    expect(s.parseGithubRef("https://github.com/acme/tools/blob/main/skills/rechnung/SKILL.md")?.dir).toBe("skills/rechnung");
    for (const bad of ["acme", "acme/tools/a/b", "https://github.com/acme/tools/tree/main/../x", "https://evil.example/acme/tools", "ac me/tools"]) expect(s.parseGithubRef(bad), bad).toBeNull();
    expect(() => s.refFromSkillsShId("open.feishu.cn/lark-vc-agent")).toThrow(s.SkillError);
  });
});

describe.skipIf(!ADMIN_URL)("Skills in der Datenbank", () => {
  it("Installation folgt der Richtlinie und wird protokolliert", async () => {
    const { user, auditLog, appSettings } = await import("@bibu/db");
    const { withUser } = await import("../src/db");
    const { assertInstallAllowed } = await import("../src/services/install-policy");
    const db = t as TestDb;
    await db.sysDb.insert(user).values({ id: "u-sk", name: "S", email: "sk@test.local", emailVerified: true, role: "user" });
    await expect(withUser("u-sk", () => assertInstallAllowed("u-sk", "skill.install", false, { id: "a/b/c" }))).rejects.toMatchObject({ status: 428 });
    await withUser("u-sk", () => assertInstallAllowed("u-sk", "skill.install", true, { id: "a/b/c" }));
    const logged = await withUser("u-sk", () => db.db.select().from(auditLog));
    expect(logged.some((r) => r.tool === "skill_install" && r.decision === "confirmed")).toBe(true);
    await db.sysDb.insert(appSettings).values({ key: "policy", value: { policy: { "skill.install": "deny" }, approvalTimeoutMinutes: 30 } });
    await expect(withUser("u-sk", () => assertInstallAllowed("u-sk", "skill.install", true, { id: "a/b/c" }))).rejects.toMatchObject({ status: 403 });
  });

  it("Werkzeuge gibt es nur mit aktivem Skill, gleiche Namen aus fremder Quelle werden abgelehnt", async () => {
    const { user } = await import("@bibu/db");
    const { withUser } = await import("../src/db");
    const registry = await import("../src/tools/registry");
    const db = t as TestDb;
    await db.sysDb.insert(user).values({ id: "u-sk2", name: "S2", email: "sk2@test.local", emailVerified: true, role: "user" });
    const before = await withUser("u-sk2", () => registry.toolsForThread("u-sk2", "text"));
    expect(before.has("use_skill")).toBe(false);
    const row = await withUser("u-sk2", () => s.saveSkill("u-sk2", { name: "rechnung", description: "Rechnungen prüfen", instructions: "Prüfe Summen.", files: [] }, "custom", null));
    const after = await withUser("u-sk2", () => registry.toolsForThread("u-sk2", "text"));
    expect(after.has("use_skill")).toBe(true);
    expect(after.has("read_skill_file")).toBe(true);
    await expect(withUser("u-sk2", () => s.saveSkill("u-sk2", { name: "rechnung", description: "x", instructions: "y", files: [] }, "skills.sh", "evil/repo/rechnung"))).rejects.toThrow(s.SkillError);
    const other = await withUser("u-sk", () => s.findEnabledSkill("u-sk", "rechnung"));
    expect(other).toBeNull();
    const { skills } = await import("@bibu/db");
    const { eq } = await import("drizzle-orm");
    const { useSkillTool, readSkillFileTool } = await import("../src/tools/builtin/skills");
    await withUser("u-sk2", () => s.saveSkill("u-sk2", { name: "vorlagen", description: "Vorlagen", instructions: "Nutze ref/brief.md.", files: [{ path: "ref/brief.md", size: 0, data: b64("Sehr geehrte Damen und Herren") }, { path: "bild.png", size: 0, data: Buffer.from([0, 1, 2, 0]).toString("base64") }] }, "custom", null));
    const ctx = { userId: "u-sk2", threadId: "t", jobId: null, projectId: null, mode: "text" as const, workspace: "users/u-sk2/threads/t", toolCallId: "c", signal: new AbortController().signal, emit: () => undefined, runner: () => Promise.reject(new Error("kein Runner")), box: () => Promise.reject(new Error("keine Box")) };
    const used = await withUser("u-sk2", () => useSkillTool.execute({ name: "Vorlagen" }, ctx));
    expect(used.isError).toBeFalsy();
    expect(used.output).toContain("Nutze ref/brief.md.");
    expect(used.output).toContain("read_skill_file");
    const file = await withUser("u-sk2", () => readSkillFileTool.execute({ name: "vorlagen", path: "./ref/brief.md" }, ctx));
    expect(file.output).toBe("Sehr geehrte Damen und Herren");
    const bin = await withUser("u-sk2", () => readSkillFileTool.execute({ name: "vorlagen", path: "bild.png" }, ctx));
    expect(bin.output).toContain("Binärdatei");
    const missing = await withUser("u-sk2", () => readSkillFileTool.execute({ name: "vorlagen", path: "../../etc/passwd" }, ctx));
    expect(missing.isError).toBe(true);
    const foreign = await withUser("u-sk", () => useSkillTool.execute({ name: "vorlagen" }, { ...ctx, userId: "u-sk" }));
    expect(foreign.isError).toBe(true);
    await withUser("u-sk2", () => db.db.update(skills).set({ enabled: false }).where(eq(skills.userId, row.userId)));
    const off = await withUser("u-sk2", () => registry.toolsForThread("u-sk2", "text"));
    expect(off.has("use_skill")).toBe(false);
  });
});
