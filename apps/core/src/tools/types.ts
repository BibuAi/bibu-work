import { z } from "zod";
import type { PermissionMode, RuleHit, ThreadEvent, ToolCategory, ToolPreview } from "@bibu/shared";
import type { RunnerClient } from "../runner/client";

export type ToolContext = {
  userId: string;
  threadId: string;
  jobId: string | null;
  projectId: string | null;
  /** The Bot that is working. */
  botId: string | null;
  /** The VM the tools run in: the working Bot's box. */
  boxKey: string;
  mode: PermissionMode;
  workspace: string;
  toolCallId: string;
  signal: AbortSignal;
  emit: (event: ThreadEvent) => void;
  runner: () => Promise<RunnerClient>;
  box: () => Promise<RunnerClient>;
};

export type ToolResult = {
  output: string;
  summary?: string;
  isError?: boolean;
  fileIds?: string[];
  html?: { title: string; html: string };
  preview?: ToolPreview;
  awaiting?: { approvalId: string };
};

export type ToolDef<S extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  category: ToolCategory;
  schema: S;
  jsonSchema?: Record<string, unknown>;
  label: (input: z.infer<S>) => string;
  classify?: (input: z.infer<S>, ctx: ToolContext) => RuleHit[];
  execute: (input: z.infer<S>, ctx: ToolContext) => Promise<ToolResult>;
};

export function defineTool<S extends z.ZodType>(def: ToolDef<S>): ToolDef {
  return def as unknown as ToolDef;
}

export function toolJsonSchema(tool: ToolDef): Record<string, unknown> {
  if (tool.jsonSchema) return tool.jsonSchema;
  const js = z.toJSONSchema(tool.schema, { target: "draft-7", io: "input" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, Math.floor(max * 0.7));
  const tail = text.slice(-Math.floor(max * 0.25));
  return `${head}\n\n[… ${text.length - head.length - tail.length} Zeichen gekürzt …]\n\n${tail}`;
}
