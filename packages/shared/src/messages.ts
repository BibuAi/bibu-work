export type ProviderMeta = Record<string, Record<string, unknown>>;

export type TextPart = { type: "text"; text: string };
export type ReasoningPart = { type: "reasoning"; text: string; providerMetadata?: ProviderMeta };
export type ToolCallPart = {
  type: "tool-call";
  toolCallId: string;
  toolName: string;
  input: unknown;
  status: "running" | "waiting" | "pending" | "done" | "error";
  approvalId?: string;
  output?: string;
  summary?: string;
  isError?: boolean;
  durationMs?: number;
  fileIds?: string[];
  preview?: ToolPreview;
  providerMetadata?: ProviderMeta;
};
export type ToolPreview = { kind: "browser"; url: string; title: string; fileId: string | null };
export type FilePart = { type: "file"; fileId: string; name: string; mediaType: string; size: number };
export type HtmlPart = { type: "html"; id: string; title: string; html: string };
export type NoticePart = {
  type: "notice";
  kind: "checkpoint" | "paused" | "resumed" | "cancelled" | "budget" | "error" | "steering" | "done" | "wake" | "trigger" | "thread" | "botmsg" | "takeover";
  text: string;
  /** For kind "thread": the thread a Bot started from here. */
  threadId?: string;
  /** For kind "botmsg": a message one Bot (from) wrote directly to another (to). */
  from?: string;
  to?: string;
};

export type MessagePart = TextPart | ReasoningPart | ToolCallPart | FilePart | HtmlPart | NoticePart;

export type MessageRole = "user" | "assistant";
/** say: a chat message a Bot wrote with send_message (what the user sees as its bubble). */
export type MessageKind = "chat" | "steering" | "reception" | "workflow-step" | "trigger" | "notice" | "summary" | "bot" | "say";

/** dm: the one private chat with a Bot. chat: a chat about a topic with one or more Bots, started by the user or a Bot. sub: the hidden work of a subagent, below the chat it was started from. */
export type ChatKind = "dm" | "chat" | "sub";

/** A reaction on a message: an emoji, by the user ("user") or a Bot (its id). */
export type Reaction = { emoji: string; by: string };

export const REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "🎉"] as const;

export type MessageDTO = {
  id: string;
  threadId: string;
  jobId: string | null;
  /** Which Bot wrote this answer, or for kind "bot" which Bot sent this message. */
  botId: string | null;
  role: MessageRole;
  kind: MessageKind;
  parts: MessagePart[];
  reactions: Reaction[];
  model: string | null;
  createdAt: string;
};

export type JobStatus = "queued" | "running" | "paused" | "waiting" | "cancelled" | "done" | "failed";
export type JobKind = "chat" | "workflow" | "cron" | "webhook" | "watch" | "wake";

export type JobDTO = {
  id: string;
  threadId: string;
  botId: string | null;
  kind: JobKind;
  status: JobStatus;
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

export type CheckpointDTO = {
  id: string;
  jobId: string;
  step: number;
  summary: string;
  costUsd: number;
  tokens: number;
  createdAt: string;
};

export type ThreadStatus = "idle" | "running" | "paused" | "waiting" | "error";

export type ThreadDTO = {
  id: string;
  /** The home Bot of the chat: its folder and box. */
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
  permissionMode: "text" | "browser" | "full" | "screen";
  provider: "chatgpt" | "anthropic" | "openai" | null;
  model: string | null;
  status: ThreadStatus;
  pinned: boolean;
  sortOrder: number | null;
  runnerId: string | null;
  networkMode: "none" | "list" | "open" | null;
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
  eyes: BotEyes;
  shape: string;
  accessory: string;
  primary: boolean;
  pinned: boolean;
  hidden: boolean;
  sortOrder: number | null;
  permissionMode: "text" | "browser" | "full" | "screen" | null;
  provider: "chatgpt" | "anthropic" | "openai" | null;
  model: string | null;
  /** Its VM has a desktop the Bot can control. */
  screen: boolean;
  /** New messages while it works: read at the next checkpoint, or wait until the turn is over. */
  busyMode: "steer" | "queue";
  networkMode: "none" | "list" | "open" | null;
  createdAt: string;
};

/** A Bot is stored as a project: name, job (instructions), face, folder and memory. */
export type BotDTO = ProjectDTO;
export type BotEyes = "square" | "round" | "wide" | "sleepy" | "happy";

export type FileDTO = {
  id: string;
  name: string;
  path: string;
  mediaType: string;
  size: number;
  source: "upload" | "agent";
  threadId: string | null;
  projectId: string | null;
  createdAt: string;
};

export type WorkspaceEntry = {
  name: string;
  path: string;
  type: "file" | "dir";
  size: number;
  mtime: string;
};

export type ThreadEvent =
  | { type: "message.created"; message: MessageDTO }
  | { type: "message.updated"; message: MessageDTO }
  | { type: "message.delta"; messageId: string; delta: string }
  | { type: "message.reasoning"; messageId: string; delta: string }
  | { type: "job.updated"; job: JobDTO }
  | { type: "checkpoint"; checkpoint: CheckpointDTO }
  | { type: "thread.updated"; thread: ThreadDTO }
  | { type: "terminal"; toolCallId: string; stream: "stdout" | "stderr" | "cmd"; data: string; at: string }
  | { type: "box.status"; status: "starting" | "running" | "stopped"; runnerId: string | null }
  | { type: "browser"; url: string; title: string; screenshotFileId: string | null }
  | { type: "message.deleted"; messageId: string }
  | { type: "screen.frame"; data: string; at: string }
  | { type: "screen.state"; active: boolean; expiresAt: string | null; reason: string | null }
  | { type: "files.changed" }
  | { type: "approval"; approval: import("./policy").ApprovalDTO };

export type NotificationDTO = {
  id: string;
  kind: string;
  title: string;
  body: string;
  threadId: string | null;
  readAt: string | null;
  createdAt: string;
};

export type UserEvent =
  | { type: "thread.updated"; thread: ThreadDTO }
  | { type: "thread.deleted"; threadId: string }
  | { type: "job.updated"; job: JobDTO }
  | { type: "notification"; notification: NotificationDTO }
  | { type: "usage.updated" }
  | { type: "projects.changed" }
  | { type: "bots.changed" }
  | { type: "approval"; approval: import("./policy").ApprovalDTO }
  | { type: "killswitch"; active: boolean; reason: string | null };
