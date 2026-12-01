import { randomUUID } from "node:crypto";
import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type {
  AutomationTarget,
  ChatKind,
  Reaction,
  MessageKind,
  MessagePart,
  MessageRole,
  JobKind,
  JobStatus,
  NotificationPrefs,
  ThreadStatus,
  WorkflowParam,
  WorkflowStep,
} from "@bibu/shared";

const id = () => text("id").primaryKey().$defaultFn(() => randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").notNull().default("user"),
  disabled: boolean("disabled").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// WebAuthn credentials for the better-auth passkey plugin (field names are what the plugin expects).
export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    aaguid: text("aaguid"),
  },
  (t) => [index("passkey_user_idx").on(t.userId), index("passkey_credential_idx").on(t.credentialID)],
);

export const invitations = pgTable("invitations", {
  id: id(),
  token: text("token").notNull().unique(),
  email: text("email"),
  role: text("role").notNull().default("user"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  usedByUserId: text("used_by_user_id"),
  usedAt: timestamp("used_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updatedAt(),
});

export const userSettings = pgTable("user_settings", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  provider: text("provider"),
  model: text("model"),
  anthropicApiKeyEnc: text("anthropic_api_key_enc"),
  openaiBaseUrl: text("openai_base_url"),
  openaiApiKeyEnc: text("openai_api_key_enc"),
  memoryEnabled: boolean("memory_enabled").notNull().default(true),
  defaultPermissionMode: text("default_permission_mode").notNull().default("text"),
  notifications: jsonb("notifications").$type<NotificationPrefs>(),
  toolPolicy: jsonb("tool_policy").$type<Record<string, "allow" | "ask" | "deny">>().notNull().default({}),
  updatedAt: updatedAt(),
});

export const userLimits = pgTable("user_limits", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  monthlyCostUsd: doublePrecision("monthly_cost_usd"),
  monthlyTokens: integer("monthly_tokens"),
  screenAllowed: boolean("screen_allowed").notNull().default(false),
  updatedAt: updatedAt(),
});

export const chatgptTokens = pgTable("chatgpt_tokens", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  idTokenEnc: text("id_token_enc").notNull(),
  accountId: text("account_id"),
  email: text("email"),
  plan: text("plan"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  lastRefreshAt: timestamp("last_refresh_at", { withTimezone: true }).notNull().defaultNow(),
  source: text("source").$type<"device" | "legacy">().notNull().default("device"),
  createdAt: createdAt(),
});

export const projects = pgTable(
  "projects",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    instructions: text("instructions").notNull().default(""),
    private: boolean("private").notNull().default(false),
    runnerId: text("runner_id"),
    // Bots: a project is a Bot with a face, a job and its own folder.
    label: text("label").notNull().default(""),
    color: text("color").notNull().default("blue"),
    eyes: text("eyes").notNull().default("square"),
    shape: text("shape").notNull().default("ball"),
    accessory: text("accessory").notNull().default("none"),
    primary: boolean("is_primary").notNull().default(false),
    pinned: boolean("pinned").notNull().default(false),
    hidden: boolean("hidden").notNull().default(false),
    sortOrder: doublePrecision("sort_order"),
    permissionMode: text("permission_mode").$type<"text" | "browser" | "full" | "screen">(),
    provider: text("provider").$type<"chatgpt" | "anthropic" | "openai">(),
    model: text("model"),
    // The Bot's own VM: a desktop (screen) is off until switched on; internet access of the VM.
    screen: boolean("screen").notNull().default(false),
    /** Turns since the last memory review of this Bot. */
    reviewTurns: integer("review_turns").notNull().default(0),
    /** Messages while the Bot works: steer (read at the next checkpoint) or queue (after the turn). */
    busyMode: text("busy_mode").$type<"steer" | "queue">().notNull().default("steer"),
    networkMode: text("network_mode").$type<"none" | "list" | "open">(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("projects_user_idx").on(t.userId)],
);

export const threads = pgTable(
  "threads",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    kind: text("kind").$type<ChatKind>().notNull().default("chat"),
    // Threads are about one topic: a short description, and which Bot started it (null: the user).
    topic: text("topic").notNull().default(""),
    createdByBot: text("created_by_bot"),
    // The newest message for the chat list.
    preview: text("preview").notNull().default(""),
    // All Bots in the chat, the home Bot (projectId: folder and box) first.
    botIds: jsonb("bot_ids").$type<string[]>().notNull().default([]),
    // Bots that answer next in a group chat, after the one that is working.
    turnQueue: jsonb("turn_queue").$type<string[]>().notNull().default([]),
    title: text("title").notNull().default("Neuer Thread"),
    permissionMode: text("permission_mode").$type<"text" | "browser" | "full" | "screen">().notNull().default("text"),
    provider: text("provider").$type<"chatgpt" | "anthropic" | "openai">(),
    model: text("model"),
    toolPolicy: jsonb("tool_policy").$type<Record<string, "allow" | "ask" | "deny">>().notNull().default({}),
    approvedRules: jsonb("approved_rules").$type<string[]>().notNull().default([]),
    status: text("status").$type<ThreadStatus>().notNull().default("idle"),
    pinned: boolean("pinned").notNull().default(false),
    sortOrder: doublePrecision("sort_order"),
    runnerId: text("runner_id"),
    networkMode: text("network_mode").$type<"none" | "list" | "open">(),
    runnerLabels: jsonb("runner_labels").$type<string[]>().notNull().default([]),
    parentThreadId: text("parent_thread_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("threads_user_idx").on(t.userId, t.lastActivityAt)],
);


export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    kind: text("kind").$type<JobKind>().notNull().default("chat"),
    botId: text("bot_id"),
    // Set when another Bot asked (message_bot): "<threadId>:<botId>" gets the answer.
    replyTo: text("reply_to"),
    status: text("status").$type<JobStatus>().notNull().default("queued"),
    title: text("title").notNull().default(""),
    step: integer("step").notNull().default(0),
    maxSteps: integer("max_steps").notNull().default(40),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    pauseReason: text("pause_reason"),
    error: text("error"),
    workflowRunId: text("workflow_run_id"),
    /** A quiet run: these messages (the trigger) go away again when the run had nothing to say. */
    quietCleanup: jsonb("quiet_cleanup").$type<string[]>(),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("jobs_user_idx").on(t.userId, t.status), index("jobs_thread_idx").on(t.threadId)],
);

export const jobCheckpoints = pgTable(
  "job_checkpoints",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    jobId: text("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    step: integer("step").notNull(),
    summary: text("summary").notNull(),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    tokens: integer("tokens").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("checkpoints_job_idx").on(t.jobId)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    jobId: text("job_id"),
    botId: text("bot_id"),
    role: text("role").$type<MessageRole>().notNull(),
    kind: text("kind").$type<MessageKind>().notNull().default("chat"),
    parts: jsonb("parts").$type<MessagePart[]>().notNull(),
    // Reactions like a thumbs up: by "user" or a Bot id.
    reactions: jsonb("reactions").$type<Reaction[]>().notNull().default([]),
    model: text("model"),
    createdAt: createdAt(),
  },
  (t) => [index("messages_thread_idx").on(t.threadId, t.createdAt)],
);

export const inbox = pgTable(
  "inbox",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    jobId: text("job_id"),
    messageId: text("message_id"),
    text: text("text").notNull(),
    /** Waits until the running turn is over and then starts a new one. */
    queued: boolean("queued").notNull().default(false),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("inbox_thread_idx").on(t.threadId, t.readAt)],
);

export const files = pgTable(
  "files",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id"),
    projectId: text("project_id"),
    name: text("name").notNull(),
    root: text("root").notNull(),
    path: text("path").notNull(),
    mediaType: text("media_type").notNull(),
    size: integer("size").notNull(),
    source: text("source").$type<"upload" | "agent">().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("files_user_idx").on(t.userId), index("files_thread_idx").on(t.threadId)],
);

export const usage = pgTable(
  "usage",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id"),
    jobId: text("job_id"),
    projectId: text("project_id"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("usage_user_idx").on(t.userId, t.createdAt)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id"),
    jobId: text("job_id"),
    runnerId: text("runner_id"),
    tool: text("tool").notNull(),
    category: text("category").notNull(),
    permissionMode: text("permission_mode").notNull(),
    decision: text("decision").notNull(),
    input: jsonb("input"),
    output: text("output"),
    status: text("status").notNull(),
    durationMs: integer("duration_ms"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_user_idx").on(t.userId, t.createdAt), index("audit_created_idx").on(t.createdAt)],
);

export const memories = pgTable(
  "memories",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id"),
    text: text("text").notNull(),
    source: text("source").$type<"user" | "agent">().notNull().default("user"),
    /** essential: always in the prompt. searchable: found with search_memories when needed. */
    kind: text("kind").$type<"essential" | "searchable">().notNull().default("essential"),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("memories_user_idx").on(t.userId)],
);

/** Tokens for scripts (the API) and for the calendar feed of the routines. Only a hash is stored. */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    scope: text("scope").$type<"api" | "ical">().notNull().default("api"),
    tokenHash: text("token_hash").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("api_tokens_hash_idx").on(t.tokenHash), index("api_tokens_user_idx").on(t.userId)],
);

/** Logins and secrets the Bots may type into a browser without ever seeing them. */
export const vaultItems = pgTable(
  "vault_items",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url"),
    username: text("username"),
    /** Encrypted. */
    secret: text("secret").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("vault_user_name_idx").on(t.userId, t.name)],
);

/** The cookies of a Bot's browser, so its logins survive (encrypted). */
export const browserProfiles = pgTable(
  "browser_profiles",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    botId: text("bot_id").notNull(),
    cookies: text("cookies").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("browser_profiles_bot_idx").on(t.userId, t.botId)],
);

export const workflows = pgTable(
  "workflows",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    projectId: text("project_id"),
    permissionMode: text("permission_mode").$type<"text" | "browser" | "full" | "screen">().notNull().default("text"),
    params: jsonb("params").$type<WorkflowParam[]>().notNull().default([]),
    steps: jsonb("steps").$type<WorkflowStep[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("workflows_user_idx").on(t.userId)],
);

export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    workflowId: text("workflow_id").notNull().references(() => workflows.id, { onDelete: "cascade" }),
    threadId: text("thread_id"),
    jobId: text("job_id"),
    params: jsonb("params").$type<Record<string, string>>().notNull().default({}),
    status: text("status").$type<JobStatus>().notNull().default("queued"),
    currentStep: integer("current_step").notNull().default(0),
    trigger: text("trigger").notNull().default("manual"),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("workflow_runs_user_idx").on(t.userId, t.createdAt)],
);

export const automations = pgTable(
  "automations",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"cron" | "webhook" | "wake" | "watch_mail" | "watch_folder">().notNull(),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    secretEnc: text("secret_enc"),
    webhookToken: text("webhook_token"),
    target: jsonb("target").$type<AutomationTarget | null>(),
    state: jsonb("state").$type<Record<string, unknown>>().notNull().default({}),
    createdBy: text("created_by").$type<"user" | "agent">().notNull().default("user"),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastError: text("last_error"),
    runCount: integer("run_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("automations_user_idx").on(t.userId),
    index("automations_due_idx").on(t.enabled, t.nextRunAt),
    uniqueIndex("automations_webhook_idx").on(t.webhookToken),
  ],
);

export const mcpServers = pgTable(
  "mcp_servers",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    transport: text("transport").$type<"http" | "sse">().notNull().default("http"),
    url: text("url").notNull(),
    headersEnc: text("headers_enc"),
    oauthEnc: text("oauth_enc"),
    registryName: text("registry_name"),
    enabled: boolean("enabled").notNull().default(true),
    lastError: text("last_error"),
    toolCount: integer("tool_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("mcp_user_name_idx").on(t.userId, t.name)],
);

export type PluginToolManifest = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  command: string;
  timeoutSec?: number;
  readOnly?: boolean;
};
export type PluginManifest = {
  name: string;
  version: string;
  description: string;
  instructions: string;
  tools: PluginToolManifest[];
};

export const plugins = pgTable(
  "plugins",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    version: text("version").notNull(),
    description: text("description").notNull().default(""),
    enabled: boolean("enabled").notNull().default(true),
    manifest: jsonb("manifest").$type<PluginManifest>().notNull(),
    path: text("path").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("plugins_user_name_idx").on(t.userId, t.name)],
);

export type SkillFile = { path: string; size: number; data: string };

export const skills = pgTable(
  "skills",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull(),
    source: text("source").$type<"skills.sh" | "github" | "custom">().notNull(),
    sourceRef: text("source_ref"),
    instructions: text("instructions").notNull(),
    files: jsonb("files").$type<SkillFile[]>().notNull().default([]),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("skills_user_name_idx").on(t.userId, t.name)],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_user_idx").on(t.userId)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id"),
    jobId: text("job_id"),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

export const terminalLog = pgTable(
  "terminal_log",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    toolCallId: text("tool_call_id").notNull(),
    stream: text("stream").$type<"stdout" | "stderr" | "cmd">().notNull(),
    data: text("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("terminal_thread_idx").on(t.threadId, t.createdAt)],
);

export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    jobId: text("job_id"),
    toolCallId: text("tool_call_id").notNull(),
    tool: text("tool").notNull(),
    rules: jsonb("rules").$type<Array<{ rule: string; detail: string }>>().notNull().default([]),
    askKeys: jsonb("ask_keys").$type<string[]>().notNull().default([]),
    title: text("title").notNull(),
    description: text("description").notNull(),
    input: jsonb("input"),
    status: text("status").$type<"pending" | "approved" | "denied" | "expired">().notNull().default("pending"),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("approvals_thread_idx").on(t.threadId, t.status), index("approvals_expiry_idx").on(t.status, t.expiresAt)],
);

export const killSwitches = pgTable(
  "kill_switches",
  {
    id: id(),
    scope: text("scope").$type<"global" | "user">().notNull(),
    targetUserId: text("target_user_id").references(() => user.id, { onDelete: "cascade" }),
    reason: text("reason").notNull().default(""),
    createdBy: text("created_by").notNull(),
    createdByRole: text("created_by_role").$type<"admin" | "user">().notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    releasedBy: text("released_by"),
  },
  (t) => [index("kill_active_idx").on(t.active, t.scope)],
);

export const runners = pgTable("runners", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  labels: jsonb("labels").$type<string[]>().notNull().default([]),
  capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  version: text("version").notNull().default(""),
  connected: boolean("connected").notNull().default(false),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  tokenHash: text("token_hash"),
  managed: boolean("managed").notNull().default(false),
  blocked: boolean("blocked").notNull().default(false),
  reportedLabels: jsonb("reported_labels").$type<string[]>().notNull().default([]),
  address: text("address"),
  createdAt: createdAt(),
});

export const schema = {
  user,
  session,
  account,
  verification,
  invitations,
  appSettings,
  userSettings,
  userLimits,
  chatgptTokens,
  projects,
  threads,
  jobs,
  jobCheckpoints,
  messages,
  inbox,
  files,
  usage,
  auditLog,
  memories,
  vaultItems,
  browserProfiles,
  apiTokens,
  workflows,
  workflowRuns,
  automations,
  mcpServers,
  plugins,
  pushSubscriptions,
  notifications,
  terminalLog,
  runners,
  approvals,
  killSwitches,
};
