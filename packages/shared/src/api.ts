import { z } from "zod";
import { PermissionMode } from "./permissions";

export const ProviderId = z.enum(["chatgpt", "anthropic", "openai"]);
export type ProviderId = z.infer<typeof ProviderId>;


export const RegisterInput = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.email(),
  password: z.string().min(8).max(200),
  inviteToken: z.string().optional(),
});

export const CreateInviteInput = z.object({
  email: z.email().optional(),
  role: z.enum(["admin", "user"]).default("user"),
  expiresInDays: z.number().int().min(1).max(60).default(7),
});

export const ChatKindInput = z.enum(["dm", "chat"]);

export const CreateThreadInput = z.object({
  projectId: z.string().nullable().optional(),
  kind: ChatKindInput.optional(),
  topic: z.string().trim().max(500).optional(),
  /** Further Bots in the chat besides the home Bot (projectId). */
  botIds: z.array(z.string().min(1)).max(12).optional(),
  title: z.string().trim().max(200).optional(),
  permissionMode: PermissionMode.optional(),
  provider: ProviderId.nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
});

export const UpdateThreadInput = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  projectId: z.string().nullable().optional(),
  permissionMode: PermissionMode.optional(),
  pinned: z.boolean().optional(),
  provider: ProviderId.nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
  networkMode: z.enum(["none", "list", "open"]).nullable().optional(),
  topic: z.string().trim().max(500).optional(),
});

export const ThreadBotsInput = z.object({ botIds: z.array(z.string().min(1)).min(1).max(12) });

export const ThreadOrderInput = z.object({ ids: z.array(z.string().min(1)).min(1).max(1000) });

export function compareThreads(a: { sortOrder: number | null; lastActivityAt: string }, b: { sortOrder: number | null; lastActivityAt: string }): number {
  if (a.sortOrder === null && b.sortOrder === null) return b.lastActivityAt.localeCompare(a.lastActivityAt);
  if (a.sortOrder === null) return -1;
  if (b.sortOrder === null) return 1;
  return a.sortOrder - b.sortOrder || b.lastActivityAt.localeCompare(a.lastActivityAt);
}

export const SendMessageInput = z.object({
  text: z.string().max(100_000),
  fileIds: z.array(z.string()).max(20).default([]),
});

export const JobControlInput = z.object({ action: z.enum(["pause", "resume", "cancel"]) });

export const ProjectInput = z.object({
  name: z.string().trim().min(1).max(120),
  instructions: z.string().max(20_000).default(""),
  private: z.boolean().default(false),
});
export const BotEyesInput = z.enum(["square", "round", "wide", "sleepy", "happy"]);
export const BotColorInput = z.string().trim().regex(/^[a-z]{2,16}$/);

export const BotInput = ProjectInput.extend({
  label: z.string().trim().max(60).default(""),
  color: BotColorInput.default("blue"),
  eyes: BotEyesInput.default("square"),
  shape: z.enum(["ball", "cube", "capsule", "blob", "egg"]).default("ball"),
  accessory: z.enum(["none", "antenna", "cap", "crown", "headphones", "sprout", "bow"]).default("none"),
  screen: z.boolean().default(false),
  busyMode: z.enum(["steer", "queue"]).default("steer"),
});

export const UpdateProjectInput = ProjectInput.omit({ private: true })
  .extend({
    label: z.string().trim().max(60),
    color: BotColorInput,
    eyes: BotEyesInput,
    shape: z.enum(["ball", "cube", "capsule", "blob", "egg"]),
    accessory: z.enum(["none", "antenna", "cap", "crown", "headphones", "sprout", "bow"]),
    pinned: z.boolean(),
    hidden: z.boolean(),
    primary: z.literal(true),
    permissionMode: PermissionMode.nullable(),
    provider: ProviderId.nullable(),
    model: z.string().trim().max(120).nullable(),
    screen: z.boolean(),
    busyMode: z.enum(["steer", "queue"]),
    networkMode: z.enum(["none", "list", "open"]).nullable(),
  })
  .partial();
export const UpdateBotInput = UpdateProjectInput;

/** Changing a message that still waits for a working Bot. */
export const QueueEditInput = z.object({ text: z.string().trim().min(1).max(20_000) });

export const MemoryInput = z.object({
  text: z.string().trim().min(1).max(2000),
  projectId: z.string().nullable().default(null),
  kind: z.enum(["essential", "searchable"]).default("essential"),
});

export const WorkflowParam = z.object({
  key: z.string().trim().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/),
  label: z.string().trim().min(1).max(120),
  defaultValue: z.string().max(5000).default(""),
  required: z.boolean().default(false),
});
export type WorkflowParam = z.infer<typeof WorkflowParam>;

export const RunnerLabel = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/, "Labels nur aus Kleinbuchstaben, Ziffern, - und _");

export const CreateRunnerInput = z.object({
  name: z.string().trim().min(1).max(80),
  labels: z.array(RunnerLabel).max(12).default([]),
});

export const UpdateRunnerInput = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  labels: z.array(RunnerLabel).max(12).optional(),
  blocked: z.boolean().optional(),
});

export const WorkflowStep = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  instruction: z.string().max(20_000),
  runnerLabels: z.array(RunnerLabel).max(8).default([]),
  script: z.string().max(20_000).default(""),
  projectId: z.string().nullable().default(null),
  position: z.object({ x: z.number().min(0).max(20_000), y: z.number().min(0).max(20_000) }).nullable().default(null),
});
export type WorkflowStep = z.infer<typeof WorkflowStep>;

export const WorkflowInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).default(""),
  projectId: z.string().nullable().default(null),
  permissionMode: PermissionMode.default("text"),
  params: z.array(WorkflowParam).max(30).default([]),
  steps: z.array(WorkflowStep).min(1).max(50),
});
export type WorkflowInput = z.infer<typeof WorkflowInput>;

export const RunWorkflowInput = z.object({ params: z.record(z.string(), z.string()).default({}) });

export const ThreadTarget = z.object({
  type: z.literal("thread"),
  prompt: z.string().min(1).max(20_000),
  projectId: z.string().nullable().default(null),
  permissionMode: PermissionMode.default("text"),
  threadId: z.string().nullable().default(null),
  /** Only report when there is something: a run without news leaves no trace in the chat. */
  quiet: z.boolean().default(false),
});
export const WorkflowTarget = z.object({
  type: z.literal("workflow"),
  workflowId: z.string(),
  params: z.record(z.string(), z.string()).default({}),
});
export const AutomationTarget = z.discriminatedUnion("type", [ThreadTarget, WorkflowTarget]);
export type AutomationTarget = z.infer<typeof AutomationTarget>;

export const CronConfig = z.object({ cron: z.string().trim().min(9).max(120), timezone: z.string().default("Europe/Berlin") });
export const WebhookConfig = z.object({
  /** Only accept calls signed with the webhook's secret (HMAC SHA-256 of the body). */
  requireSignature: z.boolean().default(false),
});
export const WakeConfig = z.object({ at: z.iso.datetime({ offset: true }), threadId: z.string(), note: z.string().max(2000).default("") });
export const MailWatchConfig = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535).default(993),
  secure: z.boolean().default(true),
  user: z.string().min(1),
  password: z.string().optional(),
  mailbox: z.string().default("INBOX"),
  fromFilter: z.string().default(""),
  subjectFilter: z.string().default(""),
  allowSelfSigned: z.boolean().default(false),
  intervalMinutes: z.number().int().min(1).max(1440).default(5),
});
export const FolderWatchConfig = z.object({
  path: z.string().min(1),
  pattern: z.string().default(""),
  intervalMinutes: z.number().int().min(1).max(1440).default(1),
});

export const AutomationKind = z.enum(["cron", "webhook", "wake", "watch_mail", "watch_folder"]);
export type AutomationKind = z.infer<typeof AutomationKind>;

export const AutomationInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cron"), name: z.string().trim().min(1).max(120), enabled: z.boolean().default(true), config: CronConfig, target: AutomationTarget }),
  z.object({ kind: z.literal("webhook"), name: z.string().trim().min(1).max(120), enabled: z.boolean().default(true), config: WebhookConfig, target: AutomationTarget }),
  z.object({ kind: z.literal("wake"), name: z.string().trim().min(1).max(120), enabled: z.boolean().default(true), config: WakeConfig, target: AutomationTarget.optional() }),
  z.object({ kind: z.literal("watch_mail"), name: z.string().trim().min(1).max(120), enabled: z.boolean().default(true), config: MailWatchConfig, target: AutomationTarget }),
  z.object({ kind: z.literal("watch_folder"), name: z.string().trim().min(1).max(120), enabled: z.boolean().default(true), config: FolderWatchConfig, target: AutomationTarget }),
]);
export type AutomationInput = z.infer<typeof AutomationInput>;

export const McpServerInput = z.object({
  name: z.string().trim().min(1).max(60).regex(/^[a-zA-Z0-9_-]+$/),
  transport: z.enum(["http", "sse"]).default("http"),
  url: z.url(),
  headers: z.record(z.string(), z.string()).default({}),
  enabled: z.boolean().default(true),
});

export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const SkillCustomInput = z.object({
  name: z.string().trim().toLowerCase().regex(SKILL_NAME, "Nur Kleinbuchstaben, Ziffern und Bindestriche, höchstens 64 Zeichen"),
  description: z.string().trim().min(1).max(1024),
  instructions: z.string().trim().min(1).max(100_000),
});

export const SkillUpdateInput = z.object({
  enabled: z.boolean().optional(),
  description: z.string().trim().min(1).max(1024).optional(),
  instructions: z.string().trim().min(1).max(100_000).optional(),
});

export const SkillInstallInput = z.object({
  id: z.string().trim().min(3).max(300),
  confirm: z.boolean().default(false),
});

export const SkillGithubInput = z.object({
  ref: z.string().trim().min(3).max(400),
  confirm: z.boolean().default(false),
});

export const McpInstallInput = z.object({
  registryName: z.string().trim().min(1).max(300),
  remote: z.number().int().min(0).max(20).default(0),
  values: z.record(z.string(), z.string().max(4000)).default({}),
  name: z.string().trim().min(1).max(60).regex(/^[a-zA-Z0-9_-]+$/).optional(),
});

export type SkillSearchHit = { id: string; source: string; skillId: string; name: string; installs: number; installable: boolean; description: string | null; logo: string | null };
export type SkillDetail = { id: string; name: string; description: string; source: string; url: string; files: string[]; preview: string; logo: string | null };
export type SkillDTO = { id: string; name: string; description: string; source: "skills.sh" | "github" | "custom"; sourceRef: string | null; enabled: boolean; files: string[]; updatedAt: string; logo: string | null };
export type McpRegistryInput = { key: string; label: string; description: string; required: boolean; secret: boolean; placeholder: string };
export type McpRegistryRemote = { transport: "http" | "sse"; url: string; inputs: McpRegistryInput[] };
export type McpRegistryEntry = { name: string; title: string; description: string; version: string; repository: string | null; website: string | null; icon: string | null; logo: string; remotes: McpRegistryRemote[]; localOnly: boolean };

export const NotificationPrefs = z.object({
  channels: z.object({ push: z.boolean(), ntfy: z.boolean(), email: z.boolean() }),
  events: z.object({ update: z.boolean(), checkpoint: z.boolean(), done: z.boolean(), error: z.boolean(), paused: z.boolean(), approval: z.boolean().default(true) }),
  ntfyUrl: z.string().default("https://ntfy.sh"),
  ntfyTopic: z.string().default(""),
  ntfyToken: z.string().default(""),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefs>;

export const defaultNotificationPrefs: NotificationPrefs = {
  channels: { push: true, ntfy: false, email: false },
  events: { update: false, checkpoint: false, done: true, error: true, paused: true, approval: true },
  ntfyUrl: "https://ntfy.sh",
  ntfyTopic: "",
  ntfyToken: "",
};

export const UserSettingsInput = z.object({
  provider: ProviderId.optional(),
  model: z.string().trim().max(120).nullable().optional(),
  anthropicApiKey: z.string().max(400).nullable().optional(),
  openaiBaseUrl: z.string().max(400).nullable().optional(),
  openaiApiKey: z.string().max(400).nullable().optional(),
  memoryEnabled: z.boolean().optional(),
  defaultPermissionMode: PermissionMode.exclude(["screen"]).optional(),
  notifications: NotificationPrefs.optional(),
});

export const MonitorSettings = z.object({
  maxSteps: z.number().int().min(1).max(500),
  maxStepCostUsd: z.number().min(0),
  maxJobCostUsd: z.number().min(0),
  maxConsecutiveErrors: z.number().int().min(1).max(50),
  maxRepeatedCalls: z.number().int().min(2).max(50),
});
export type MonitorSettings = z.infer<typeof MonitorSettings>;

export const PriceOverride = z.object({ input: z.number().min(0), output: z.number().min(0), cacheRead: z.number().min(0).optional() });

export const AdminModelSettingsInput = z.object({
  anthropicApiKey: z.string().max(400).nullable().optional(),
  openaiBaseUrl: z.string().max(400).nullable().optional(),
  openaiApiKey: z.string().max(400).nullable().optional(),
  defaultProvider: ProviderId.nullable().optional(),
  defaultModels: z.object({ anthropic: z.string(), openai: z.string(), chatgpt: z.string() }).partial().optional(),
  allowUserKeys: z.boolean().optional(),
  prices: z.record(z.string(), PriceOverride).optional(),
  monitor: MonitorSettings.partial().optional(),
});

export const BudgetInput = z.object({
  monthlyCostUsd: z.number().min(0).nullable(),
  monthlyTokens: z.number().int().min(0).nullable(),
});

export const UpdateUserRoleInput = z.object({ role: z.enum(["admin", "user"]) });

export const PushSubscriptionInput = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string(), auth: z.string() }),
});

/** A login or secret in the vault. The secret is write only. */
export const VaultInput = z.object({
  name: z.string().trim().min(1).max(80),
  url: z.string().trim().max(500).nullable().default(null),
  username: z.string().trim().max(200).nullable().default(null),
  secret: z.string().min(1).max(5000),
});
export type VaultItemDTO = { id: string; name: string; url: string | null; username: string | null; updatedAt: string };

/** What the user does in the browser of a Bot while taking over. */
export const BrowserInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("click"), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  z.object({ type: z.literal("type"), text: z.string().max(2000) }),
  z.object({ type: z.literal("key"), key: z.enum(["Enter", "Tab", "Backspace", "Escape", "ArrowDown", "ArrowUp"]) }),
  z.object({ type: z.literal("scroll"), dy: z.number().min(-3000).max(3000) }),
  z.object({ type: z.literal("goto"), url: z.string().max(2000) }),
  z.object({ type: z.literal("back") }),
]);

export const ApiTokenInput = z.object({ name: z.string().trim().min(1).max(80), scope: z.enum(["api", "ical"]).default("api") });
export type ApiTokenDTO = { id: string; name: string; scope: "api" | "ical"; lastUsedAt: string | null; createdAt: string };
