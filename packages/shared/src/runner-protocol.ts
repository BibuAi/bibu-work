import { z } from "zod";

export const RunnerInfo = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  labels: z.array(z.string()),
  capabilities: z.array(z.string()),
  version: z.string(),
});
export type RunnerInfo = z.infer<typeof RunnerInfo>;

export const WorkspaceMount = z.object({
  workspace: z.string().min(1),
  plugins: z.array(z.object({ name: z.string(), path: z.string() })).default([]),
});
export type WorkspaceMount = z.infer<typeof WorkspaceMount>;

export const BoxNetwork = z.enum(["none", "list", "open"]);
export type BoxNetwork = z.infer<typeof BoxNetwork>;

export const BoxEnsureParams = z.object({
  threadId: z.string(),
  userId: z.string(),
  mount: WorkspaceMount,
  network: BoxNetwork.default("none"),
  desktop: z.boolean().default(false),
});
export const BoxEnsureResult = z.object({ containerId: z.string(), created: z.boolean() });

export const BoxExecParams = z.object({
  threadId: z.string(),
  command: z.string(),
  cwd: z.string().optional(),
  timeoutSec: z.number().int().positive().max(3600),
  env: z.record(z.string(), z.string()).optional(),
  stdin: z.string().optional(),
});
export const BoxExecResult = z.object({
  exitCode: z.number().int(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number(),
  timedOut: z.boolean(),
  truncated: z.boolean(),
});
export type BoxExecResult = z.infer<typeof BoxExecResult>;

export const BoxStopParams = z.object({ threadId: z.string() });
export const BoxStatusParams = z.object({ threadId: z.string() });
export const BoxStatusResult = z.object({
  running: z.boolean(),
  containerId: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
});
export type BoxStatusResult = z.infer<typeof BoxStatusResult>;

export const BoxListResult = z.object({
  boxes: z.array(
    z.object({ threadId: z.string(), userId: z.string(), containerId: z.string(), running: z.boolean(), lastUsedAt: z.string() }),
  ),
});
export type BoxListResult = z.infer<typeof BoxListResult>;

export const FsReadParams = z.object({
  root: z.string(),
  path: z.string(),
  encoding: z.enum(["utf8", "base64"]),
  maxBytes: z.number().int().positive(),
});
export const FsReadResult = z.object({ content: z.string(), size: z.number(), truncated: z.boolean() });
export type FsReadResult = z.infer<typeof FsReadResult>;

export const FsWriteParams = z.object({
  root: z.string(),
  path: z.string(),
  content: z.string(),
  encoding: z.enum(["utf8", "base64"]),
});
export const FsWriteResult = z.object({ size: z.number(), path: z.string() });

export const FsListParams = z.object({ root: z.string(), path: z.string(), recursive: z.boolean().default(false) });
export const FsListResult = z.object({
  entries: z.array(
    z.object({ name: z.string(), path: z.string(), type: z.enum(["file", "dir"]), size: z.number(), mtime: z.string() }),
  ),
});
export type FsListResult = z.infer<typeof FsListResult>;

export const runnerMethods = {
  "box.ensure": { params: BoxEnsureParams, result: BoxEnsureResult },
  "box.exec": { params: BoxExecParams, result: BoxExecResult },
  "box.cancel": { params: z.object({ execId: z.string() }), result: z.object({ cancelled: z.boolean() }) },
  "box.stop": { params: BoxStopParams, result: z.object({ stopped: z.boolean() }) },
  "box.status": { params: BoxStatusParams, result: BoxStatusResult },
  "box.list": { params: z.object({}), result: BoxListResult },
  "fs.read": { params: FsReadParams, result: FsReadResult },
  "fs.write": { params: FsWriteParams, result: FsWriteResult },
  "fs.list": { params: FsListParams, result: FsListResult },
  "fs.remove": { params: z.object({ root: z.string(), path: z.string() }), result: z.object({ removed: z.boolean() }) },
  "egress.allowlist": { params: z.object({ domains: z.array(z.string()) }), result: z.object({ written: z.number() }) },
} as const;

export type RunnerMethod = keyof typeof runnerMethods;
export type RunnerParams<M extends RunnerMethod> = z.input<(typeof runnerMethods)[M]["params"]>;
export type RunnerResult<M extends RunnerMethod> = z.infer<(typeof runnerMethods)[M]["result"]>;

export const CoreToRunner = z.discriminatedUnion("type", [
  z.object({ type: z.literal("welcome"), coreVersion: z.string() }),
  z.object({ type: z.literal("request"), id: z.string(), method: z.string(), params: z.unknown() }),
  z.object({ type: z.literal("ping"), at: z.number() }),
]);
export type CoreToRunner = z.infer<typeof CoreToRunner>;

export const RunnerToCore = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello"), token: z.string(), runner: RunnerInfo }),
  z.object({ type: z.literal("response"), id: z.string(), ok: z.literal(true), result: z.unknown() }),
  z.object({ type: z.literal("error"), id: z.string(), ok: z.literal(false), error: z.string() }),
  z.object({ type: z.literal("output"), id: z.string(), stream: z.enum(["stdout", "stderr"]), data: z.string() }),
  z.object({ type: z.literal("box"), threadId: z.string(), status: z.enum(["starting", "running", "stopped"]) }),
  z.object({ type: z.literal("pong"), at: z.number() }),
]);
export type RunnerToCore = z.infer<typeof RunnerToCore>;
