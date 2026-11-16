import path from "node:path";
import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const Env = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: z.string().min(1),
  DATABASE_SYSTEM_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(16),
  APP_URL: z.string().url().default("http://localhost:3000"),
  TRUSTED_ORIGINS: z.string().default(""),
  CORE_PORT: z.coerce.number().int().default(4000),
  RUNNER_PORT: z.coerce.number().int().default(4001),
  DATA_DIR: z.string().default("./data"),
  RUNNER_TOKEN: z.string().min(8),
  ENCRYPTION_KEY: optional,
  ANTHROPIC_API_KEY: optional,
  OPENAI_BASE_URL: optional,
  OPENAI_API_KEY: optional,
  DEFAULT_PROVIDER: z.enum(["chatgpt", "anthropic", "openai"]).optional(),
  DEFAULT_MODEL_ANTHROPIC: z.string().default("claude-opus-5-5"),
  DEFAULT_MODEL_OPENAI: z.string().default("gpt-4o-mini"),
  DEFAULT_MODEL_CHATGPT: optional,
  CHATGPT_AUTH_ISSUER: z.string().default("https://auth.openai.com"),
  CHATGPT_CLIENT_ID: z.string().default("app_EMoamEEZ73f0CkXaXp7hrann"),
  CHATGPT_BASE_URL: z.string().default("https://chatgpt.com/backend-api/codex"),
  CHATGPT_CLIENT_VERSION: z.string().default("0.169.0"),
  FIRECRAWL_API_URL: z.string().default("http://firecrawl-api:3002"),
  FIRECRAWL_API_KEY: optional,
  GITHUB_TOKEN: optional,
  SKILLS_API_URL: z.string().default("https://skills.sh"),
  MCP_REGISTRY_URL: z.string().default("https://registry.modelcontextprotocol.io"),
  BROWSERLESS_URL: z.string().default("ws://browserless:3000"),
  BROWSERLESS_TOKEN: optional,
  VAPID_PUBLIC_KEY: optional,
  VAPID_PRIVATE_KEY: optional,
  VAPID_SUBJECT: z.string().default("mailto:admin@localhost"),
  SMTP_URL: optional,
  SMTP_FROM: z.string().default("BibuWork <bibu@localhost>"),
  LOG_LEVEL: z.string().default("info"),
  MAX_UPLOAD_MB: z.coerce.number().default(50),
});

export type Env = z.infer<typeof Env>;

function load(): Env {
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = Env.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Ungültige Umgebungsvariablen:\n${issues}`);
  }
  return { ...parsed.data, DATA_DIR: path.resolve(parsed.data.DATA_DIR) };
}

export const env = load();
