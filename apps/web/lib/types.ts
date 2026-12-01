export type {
  MessageDTO,
  MessagePart,
  ThreadDTO,
  ProjectDTO,
  BotDTO,
  ChatKind,
  JobDTO,
  CheckpointDTO,
  FileDTO,
  ThreadEvent,
  UserEvent,
  NotificationDTO,
  NotificationPrefs,
  PermissionMode,
  ProviderId,
  WorkflowParam,
  WorkflowStep,
  AutomationTarget,
  ToolCallPart,
  NoticePart,
  ApprovalDTO,
  Decision,
} from "@bibu/shared";

import type { NotificationPrefs, PermissionMode, ProviderId } from "@bibu/shared";

export type Me = {
  user: { id: string; name: string; email: string; role: "admin" | "user" };
  provider: ProviderId | null;
  providerProblem: string | null;
  chatgpt: { connected: boolean; email: string | null; plan: string | null };
  budget: { usedCostUsd: number; usedTokens: number; limitCostUsd: number | null; limitTokens: number | null; exceeded: boolean; reason: string | null };
  killSwitch: { active: boolean; reason: string | null; scope: "global" | "user" | null; id: string | null };
  settings: {
    provider: ProviderId | null;
    model: string | null;
    hasAnthropicKey: boolean;
    openaiBaseUrl: string | null;
    hasOpenaiKey: boolean;
    memoryEnabled: boolean;
    defaultPermissionMode: PermissionMode;
    screenAllowed: boolean;
    notifications: NotificationPrefs;
  };
  instance: {
    hasAnthropic: boolean;
    hasOpenai: boolean;
    allowUserKeys: boolean;
    defaultModels: { anthropic: string; openai: string; chatgpt: string | null };
    emailAvailable: boolean;
    runners: number;
  };
};

export type WorkspaceEntry = { name: string; path: string; type: "file" | "dir"; size: number; mtime: string };
