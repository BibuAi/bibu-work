import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTestDatabase, type TestDb } from "../../../packages/db/test/helpers";

export { ADMIN_URL } from "../../../packages/db/test/helpers";

export async function bootCoreEnv(): Promise<TestDb> {
  const t = await createTestDatabase();
  process.env.DATABASE_URL = t.appUrl;
  process.env.DATABASE_SYSTEM_URL = t.systemUrl;
  process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
  process.env.RUNNER_TOKEN = "test-runner-token";
  process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "bibu-test-"));
  process.env.LOG_LEVEL = "silent";
  return t;
}
