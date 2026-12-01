import type { jobCheckpoints, jobs, messages, notifications, projects, threads } from "@bibu/db";
import type { CheckpointDTO, JobDTO, MessageDTO, NotificationDTO, ProjectDTO, ThreadDTO } from "@bibu/shared";

export const threadDTO = (t: typeof threads.$inferSelect): ThreadDTO => ({
  id: t.id,
  projectId: t.projectId,
  kind: t.kind,
  botIds: t.botIds.length ? t.botIds : t.projectId ? [t.projectId] : [],
  title: t.title,
  topic: t.topic,
  createdByBot: t.createdByBot ?? null,
  preview: t.preview,
  permissionMode: t.permissionMode,
  provider: t.provider,
  model: t.model,
  status: t.status,
  pinned: t.pinned,
  sortOrder: t.sortOrder ?? null,
  runnerId: t.runnerId,
  networkMode: t.networkMode ?? null,
  runnerLabels: t.runnerLabels,
  parentThreadId: t.parentThreadId ?? null,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
  lastActivityAt: t.lastActivityAt.toISOString(),
});

export const messageDTO = (m: typeof messages.$inferSelect): MessageDTO => ({
  id: m.id,
  threadId: m.threadId,
  jobId: m.jobId,
  botId: m.botId ?? null,
  role: m.role,
  kind: m.kind,
  parts: m.parts,
  reactions: m.reactions ?? [],
  model: m.model,
  createdAt: m.createdAt.toISOString(),
});

export const jobDTO = (j: typeof jobs.$inferSelect): JobDTO => ({
  id: j.id,
  threadId: j.threadId,
  botId: j.botId ?? null,
  kind: j.kind,
  status: j.status,
  title: j.title,
  step: j.step,
  maxSteps: j.maxSteps,
  costUsd: j.costUsd,
  inputTokens: j.inputTokens,
  outputTokens: j.outputTokens,
  pauseReason: j.pauseReason,
  error: j.error,
  createdAt: j.createdAt.toISOString(),
  startedAt: j.startedAt?.toISOString() ?? null,
  finishedAt: j.finishedAt?.toISOString() ?? null,
});

export const checkpointDTO = (c: typeof jobCheckpoints.$inferSelect): CheckpointDTO => ({
  id: c.id,
  jobId: c.jobId,
  step: c.step,
  summary: c.summary,
  costUsd: c.costUsd,
  tokens: c.tokens,
  createdAt: c.createdAt.toISOString(),
});

export const projectDTO = (p: typeof projects.$inferSelect): ProjectDTO => ({
  id: p.id,
  name: p.name,
  instructions: p.instructions,
  private: p.private,
  runnerId: p.runnerId ?? null,
  label: p.label,
  color: p.color,
  eyes: p.eyes as ProjectDTO["eyes"],
  shape: p.shape,
  accessory: p.accessory,
  primary: p.primary,
  pinned: p.pinned,
  hidden: p.hidden,
  sortOrder: p.sortOrder ?? null,
  permissionMode: p.permissionMode ?? null,
  provider: p.provider ?? null,
  model: p.model ?? null,
  screen: p.screen,
  busyMode: p.busyMode,
  networkMode: p.networkMode ?? null,
  createdAt: p.createdAt.toISOString(),
});

export const notificationDTO = (n: typeof notifications.$inferSelect): NotificationDTO => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  body: n.body,
  threadId: n.threadId,
  readAt: n.readAt?.toISOString() ?? null,
  createdAt: n.createdAt.toISOString(),
});
