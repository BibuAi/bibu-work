// Mirrors packages/shared/src/messages.ts and policy.ts. Keep in sync when the API changes.

export type PermissionMode = 'text' | 'browser' | 'full' | 'screen';
export type ProviderId = 'chatgpt' | 'anthropic' | 'openai';

/** dm: the one private chat with a Bot. chat: a chat with one or more Bots. quick: a short chat that goes away after 7 days. */
export type ChatKind = 'dm' | 'chat' | 'sub';

export type ThreadDTO = {
  id: string;
  /** The home Bot of the chat (its folder and box). */
  projectId: string | null;
  kind: ChatKind;
  /** All Bots in the chat, the home Bot first. */
  botIds: string[];
  title: string;
  /** What a thread is about. */
  topic: string;
  /** The Bot that started the thread, null when the user did. */
  createdByBot: string | null;
  /** The newest message, for the chat list. */
  preview: string;
  permissionMode: PermissionMode;
  provider: ProviderId | null;
  model: string | null;
  status: 'idle' | 'running' | 'paused' | 'waiting' | 'error';
  pinned: boolean;
  sortOrder: number | null;
  runnerId: string | null;
  networkMode: 'none' | 'list' | 'open' | null;
  runnerLabels: string[];
  parentThreadId: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
};

export type ProjectDTO = {
  id: string;
  name: string;
  instructions: string;
  private: boolean;
  runnerId: string | null;
  label: string;
  color: string;
  eyes: string;
  shape: string;
  accessory: string;
  primary: boolean;
  pinned: boolean;
  hidden: boolean;
  sortOrder: number | null;
  permissionMode: PermissionMode | null;
  provider: ProviderId | null;
  model: string | null;
  screen: boolean;
  busyMode?: 'steer' | 'queue';
  networkMode: 'none' | 'list' | 'open' | null;
  createdAt: string;
};

/** A Bot is stored as a project: name, job (instructions), face, folder and memory. */
export type BotDTO = ProjectDTO;

export type ToolPreview = { kind: 'browser'; url: string; title: string; fileId: string | null };

export type TextPart = { type: 'text'; text: string };
export type ReasoningPart = { type: 'reasoning'; text: string };
export type ToolCallPart = {
  type: 'tool-call';
  toolCallId: string;
  toolName: string;
  input: unknown;
  status: 'running' | 'waiting' | 'pending' | 'done' | 'error';
  approvalId?: string;
  output?: unknown;
  summary?: string;
  isError?: boolean;
  durationMs?: number;
  fileIds?: string[];
  preview?: ToolPreview;
};
export type FilePart = { type: 'file'; fileId: string; name: string; mediaType: string; size: number };
export type HtmlPart = { type: 'html'; id: string; title: string; html: string };
export type NoticePart = {
  type: 'notice';
  kind:
    | 'checkpoint'
    | 'paused'
    | 'resumed'
    | 'cancelled'
    | 'budget'
    | 'error'
    | 'steering'
    | 'done'
    | 'wake'
    | 'trigger'
    | 'thread'
    | 'botmsg'
    | 'takeover';
  text: string;
  /** For kind "thread": the thread a Bot started from here. */
  threadId?: string;
  /** For kind "botmsg": a message one Bot (from) wrote directly to another (to). */
  from?: string;
  to?: string;
};
export type MessagePart = TextPart | ReasoningPart | ToolCallPart | FilePart | HtmlPart | NoticePart;

/** A reaction on a message: an emoji, by the user ("user") or a Bot (its id). */
export type Reaction = { emoji: string; by: string };
export const REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '🎉'];

export type MessageDTO = {
  id: string;
  threadId: string;
  jobId: string | null;
  /** Which Bot wrote this answer, or for kind "bot" which Bot sent the message. */
  botId?: string | null;
  role: 'user' | 'assistant';
  kind: 'chat' | 'steering' | 'reception' | 'workflow-step' | 'trigger' | 'notice' | 'summary' | 'bot' | 'say';
  parts: MessagePart[];
  reactions?: Reaction[];
  model: string | null;
  createdAt: string;
};

export type JobDTO = {
  id: string;
  threadId: string;
  botId?: string | null;
  kind: string;
  status: 'queued' | 'running' | 'paused' | 'waiting' | 'cancelled' | 'done' | 'failed';
  title: string;
  step: number;
  maxSteps: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  pauseReason: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type FileDTO = {
  id: string;
  name: string;
  path: string;
  mediaType: string;
  size: number;
  source: 'upload' | 'agent';
  threadId: string | null;
  projectId: string | null;
  createdAt: string;
};

export type ApprovalDTO = {
  id: string;
  threadId: string;
  jobId: string | null;
  toolCallId: string;
  tool: string;
  rules: { rule: string; detail: string }[];
  title: string;
  description: string;
  input: unknown;
  status: 'pending' | 'approved' | 'denied' | 'expired';
  expiresAt: string | null;
  decidedAt: string | null;
  createdAt: string;
};

export type NotificationDTO = {
  id: string;
  kind: string;
  title: string;
  body: string;
  threadId: string | null;
  readAt: string | null;
  createdAt: string;
};

export type CheckpointDTO = {
  id: string;
  jobId: string;
  step: number;
  summary: string;
  costUsd: number;
  tokens: number;
  createdAt: string;
};

export type ThreadDetail = {
  thread: ThreadDTO;
  messages: MessageDTO[];
  job: JobDTO | null;
  /** Every unfinished job: several Bots can work at once. */
  jobs?: JobDTO[];
  checkpoints?: CheckpointDTO[];
  files: FileDTO[];
  approvals: ApprovalDTO[];
};

export type WorkspaceEntry = { name: string; path: string; type: 'file' | 'dir'; size: number; mtime: string };
export type TerminalLine = { toolCallId: string; stream: 'stdout' | 'stderr' | 'cmd'; data: string; at: string };
export type BoxStatus = { running: boolean; lastUsedAt?: string | null; runner: { id: string; name: string; labels: string[] } | null };

export type ThreadEvent =
  | { type: 'message.created'; message: MessageDTO }
  | { type: 'message.updated'; message: MessageDTO }
  | { type: 'message.delta'; messageId: string; delta: string }
  | { type: 'message.reasoning'; messageId: string; delta: string }
  | { type: 'job.updated'; job: JobDTO }
  | { type: 'thread.updated'; thread: ThreadDTO }
  | { type: 'files.changed' }
  | { type: 'approval'; approval: ApprovalDTO }
  | { type: string };

export type UserEvent =
  | { type: 'thread.updated'; thread: ThreadDTO }
  | { type: 'thread.deleted'; threadId: string }
  | { type: 'job.updated'; job: JobDTO }
  | { type: 'notification'; notification: NotificationDTO }
  | { type: 'projects.changed' }
  | { type: 'bots.changed' }
  | { type: 'approval'; approval: ApprovalDTO }
  | { type: 'killswitch'; active: boolean; reason: string | null }
  | { type: string };

export type Decision = 'allow' | 'ask' | 'deny';

export type NotificationPrefs = {
  channels: { push: boolean; ntfy: boolean; email: boolean };
  events: { update: boolean; checkpoint: boolean; done: boolean; error: boolean; paused: boolean; approval: boolean };
  ntfyUrl: string;
  ntfyTopic: string;
  ntfyToken: string;
};

export type Me = {
  user: { id: string; name: string; email: string; role: 'admin' | 'user' };
  provider: ProviderId | null;
  providerProblem: string | null;
  chatgpt?: { connected: boolean; email: string | null; plan: string | null };
  budget: {
    usedCostUsd: number;
    usedTokens: number;
    limitCostUsd: number | null;
    limitTokens: number | null;
    exceeded?: boolean;
    reason?: string | null;
  };
  killSwitch: { active: boolean; reason: string | null; scope?: 'global' | 'user' | null; id?: string | null };
  settings: {
    provider?: ProviderId | null;
    model?: string | null;
    hasAnthropicKey?: boolean;
    openaiBaseUrl?: string | null;
    hasOpenaiKey?: boolean;
    defaultPermissionMode: PermissionMode;
    screenAllowed: boolean;
    memoryEnabled: boolean;
    notifications?: NotificationPrefs;
  };
  instance?: {
    hasAnthropic: boolean;
    hasOpenai: boolean;
    allowUserKeys: boolean;
    defaultModels: { anthropic: string; openai: string; chatgpt: string | null };
    emailAvailable: boolean;
    runners: number;
  };
};

export type ModelOptions = {
  defaultProvider: ProviderId | null;
  providers: {
    id: ProviderId;
    label: string;
    defaultModel: string | null;
    models: { id: string; name: string }[];
  }[];
};

export function compareThreads(a: ThreadDTO, b: ThreadDTO): number {
  if (a.sortOrder === null && b.sortOrder === null) return b.lastActivityAt.localeCompare(a.lastActivityAt);
  if (a.sortOrder === null) return -1;
  if (b.sortOrder === null) return 1;
  return a.sortOrder - b.sortOrder || b.lastActivityAt.localeCompare(a.lastActivityAt);
}

// --- Monitor, workflows, automations, extensions (see apps/core/src/http/routes) ---

export type MonitorJob = JobDTO & { threadTitle: string };
export type MonitorData = {
  active: MonitorJob[];
  recent: MonitorJob[];
  runners: { id: string; name: string; labels: string[]; capabilities: string[] }[];
};
export type MonitorDetail = {
  job: JobDTO;
  thread: ThreadDTO | null;
  checkpoints: { id: string; jobId: string; step: number; summary: string; costUsd: number; tokens: number; createdAt: string }[];
  log: {
    id: string;
    tool: string;
    status: string;
    decision: string;
    durationMs: number | null;
    output: string | null;
    input: unknown;
    createdAt: string;
  }[];
};
export type KillSwitch = {
  active: boolean;
  reason: string | null;
  scope: 'global' | 'user' | null;
  id: string | null;
  ownId: string | null;
};

export type WorkflowParam = { key: string; label: string; defaultValue: string; required: boolean };
export type WorkflowStep = { id: string; title: string; instruction: string; runnerLabels: string[]; script: string };
export type WorkflowDTO = {
  id: string;
  name: string;
  description: string;
  projectId: string | null;
  permissionMode: PermissionMode;
  params: WorkflowParam[];
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
  runCount: number;
  lastRunAt: string | null;
};
export type WorkflowRun = {
  id: string;
  threadId: string;
  jobId: string;
  status: JobDTO['status'];
  currentStep: number;
  params: Record<string, string>;
  trigger: string;
  createdAt: string;
  finishedAt: string | null;
};

export type AutomationKind = 'cron' | 'webhook' | 'wake' | 'watch_mail' | 'watch_folder';
export type AutomationDTO = {
  id: string;
  kind: AutomationKind;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  hasSecret: boolean;
  target:
    | { type: 'thread'; prompt: string; projectId: string | null; permissionMode: PermissionMode; threadId: string | null }
    | { type: 'workflow'; workflowId: string; params: Record<string, string> }
    | null;
  createdBy: 'user' | 'agent';
  webhookUrl: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastError: string | null;
  runCount: number;
  createdAt: string;
};

export type SkillDTO = {
  id: string;
  name: string;
  description: string;
  source: 'skills.sh' | 'github' | 'custom';
  sourceRef: string | null;
  enabled: boolean;
  files: string[];
  updatedAt: string;
  logo: string | null;
};
export type SkillSearchHit = {
  id: string;
  source: string;
  skillId: string;
  name: string;
  installs: number;
  installable: boolean;
  description: string | null;
  logo: string | null;
};
export type McpServerDTO = {
  id: string;
  name: string;
  transport: 'http' | 'sse';
  url: string;
  enabled: boolean;
  hasHeaders: boolean;
  registryName: string | null;
  auth: 'needed' | 'connected' | null;
  lastError: string | null;
  toolCount: number;
  createdAt: string;
};
export type McpTestResult = { ok: boolean; tools: string[]; error: string | null; authUrl: string | null };
export type PluginDTO = {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  tools: { name: string; description: string }[];
  hasInstructions: boolean;
  path: string;
  updatedAt: string;
};
