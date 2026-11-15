import type { LanguageModelV4, LanguageModelV4FunctionTool, LanguageModelV4Prompt } from "@ai-sdk/provider";
import type { MessagePart, ProviderMeta, ReasoningPart, TextPart, ToolCallPart } from "@bibu/shared";
import type { ToolDef } from "../tools/types";
import { toolJsonSchema } from "../tools/types";

export type StepUsage = { inputTokens: number; outputTokens: number; cachedInputTokens: number };

export type StepResult = {
  parts: MessagePart[];
  toolCalls: ToolCallPart[];
  usage: StepUsage;
  finish: string;
  error: string | null;
};

export function functionTools(tools: Map<string, ToolDef>): LanguageModelV4FunctionTool[] {
  return [...tools.values()].map((t) => ({ type: "function", name: t.name, description: t.description, inputSchema: toolJsonSchema(t) as never }));
}

function parseInput(raw: string): unknown {
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { _raw: raw };
  }
}

export async function runModelStep(opts: {
  model: LanguageModelV4;
  prompt: LanguageModelV4Prompt;
  tools: Map<string, ToolDef> | null;
  signal: AbortSignal;
  maxOutputTokens?: number;
  onText: (delta: string) => void;
  onReasoning: (delta: string) => void;
  onPartsChanged: (parts: MessagePart[]) => void;
}): Promise<StepResult> {
  const parts: MessagePart[] = [];
  const textById = new Map<string, TextPart>();
  const reasoningById = new Map<string, ReasoningPart>();
  const toolCalls: ToolCallPart[] = [];
  const usage: StepUsage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
  let finish = "stop";
  let error: string | null = null;
  const fnTools = opts.tools && opts.tools.size ? functionTools(opts.tools) : undefined;

  const { stream } = await opts.model.doStream({
    prompt: opts.prompt,
    tools: fnTools,
    toolChoice: fnTools ? { type: "auto" } : undefined,
    abortSignal: opts.signal,
    maxOutputTokens: opts.maxOutputTokens ?? 32_000,
  });
  const reader = stream.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      switch (value.type) {
        case "text-start": {
          const p: TextPart = { type: "text", text: "" };
          textById.set(value.id, p);
          parts.push(p);
          break;
        }
        case "text-delta": {
          let p = textById.get(value.id);
          if (!p) {
            p = { type: "text", text: "" };
            textById.set(value.id, p);
            parts.push(p);
          }
          p.text += value.delta;
          opts.onText(value.delta);
          break;
        }
        case "reasoning-start": {
          const p: ReasoningPart = { type: "reasoning", text: "" };
          if (value.providerMetadata) p.providerMetadata = value.providerMetadata as ProviderMeta;
          reasoningById.set(value.id, p);
          parts.push(p);
          break;
        }
        case "reasoning-delta": {
          let p = reasoningById.get(value.id);
          if (!p) {
            p = { type: "reasoning", text: "" };
            reasoningById.set(value.id, p);
            parts.push(p);
          }
          p.text += value.delta;
          if (value.providerMetadata) p.providerMetadata = { ...(p.providerMetadata ?? {}), ...(value.providerMetadata as ProviderMeta) };
          opts.onReasoning(value.delta);
          break;
        }
        case "reasoning-end": {
          const p = reasoningById.get(value.id);
          if (p && value.providerMetadata) p.providerMetadata = { ...(p.providerMetadata ?? {}), ...(value.providerMetadata as ProviderMeta) };
          break;
        }
        case "tool-call": {
          const call: ToolCallPart = {
            type: "tool-call",
            toolCallId: value.toolCallId,
            toolName: value.toolName,
            input: parseInput(value.input),
            status: "running",
          };
          if (value.providerMetadata) call.providerMetadata = value.providerMetadata as ProviderMeta;
          toolCalls.push(call);
          parts.push(call);
          opts.onPartsChanged(parts);
          break;
        }
        case "finish": {
          usage.inputTokens = value.usage.inputTokens.total ?? 0;
          usage.outputTokens = value.usage.outputTokens.total ?? 0;
          usage.cachedInputTokens = value.usage.inputTokens.cacheRead ?? 0;
          finish = value.finishReason.unified;
          break;
        }
        case "error": {
          error = value.error instanceof Error ? value.error.message : typeof value.error === "string" ? value.error : JSON.stringify(value.error);
          break;
        }
        default:
          break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const cleaned = parts.filter((p) => !(p.type === "text" && !p.text) && !(p.type === "reasoning" && !p.text && !p.providerMetadata));
  return { parts: cleaned, toolCalls, usage, finish, error };
}
