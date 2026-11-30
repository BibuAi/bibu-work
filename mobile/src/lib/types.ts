// Mirrors packages/shared/src/messages.ts and policy.ts. Keep in sync when the API changes.

export type PermissionMode = 'text' | 'browser' | 'full' | 'screen';
export type ProviderId = 'chatgpt' | 'anthropic' | 'openai';

export type ThreadDTO = {
  id: string;
  projectId: string | null;
  title: string;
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
  createdAt: string;
};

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
    | 'trigger';
  text: string;
};
export type MessagePart = TextPart | ReasoningPart | ToolCallPart | FilePart | HtmlPart | NoticePart;

export type MessageDTO = {
  id: string;
  threadId: string;
  jobId: string | null;
  role: 'user' | 'assistant';
  kind: 'chat' | 'steering' | 'reception' | 'workflow-step' | 'trigger' | 'notice';
  parts: MessagePart[];
  model: string | null;
  createdAt: string;
};

export type JobDTO = {
  id: string;
  threadId: string;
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

export type ThreadDetail = {
  thread: ThreadDTO;
  messages: MessageDTO[];
  job: JobDTO | null;
  files: FileDTO[];
  approvals: ApprovalDTO[];
};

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
  | { type: 'approval'; approval: ApprovalDTO }
  | { type: 'killswitch'; active: boolean; reason: string | null }
  | { type: string };

export type Me = {
  user: { id: string; name: string; email: string; role: 'admin' | 'user' };
  provider: ProviderId | null;
  providerProblem: string | null;
  budget: {
    usedCostUsd: number;
    usedTokens: number;
    limitCostUsd: number | null;
    limitTokens: number | null;
  };
  killSwitch: { active: boolean; reason: string | null };
  settings: {
    defaultPermissionMode: PermissionMode;
    screenAllowed: boolean;
    memoryEnabled: boolean;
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
