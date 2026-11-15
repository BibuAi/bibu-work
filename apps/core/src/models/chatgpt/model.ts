import { randomUUID } from "node:crypto";
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4GenerateResult,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
  LanguageModelV4Usage,
  SharedV4Warning,
} from "@ai-sdk/provider";
import type { ChatGptTransport } from "./transport";

type InputItem = Record<string, unknown>;

function toBase64(data: Uint8Array | string): string {
  return typeof data === "string" ? data : Buffer.from(data).toString("base64");
}

function fileToContent(part: { data: unknown; mediaType: string; filename?: string }): InputItem | null {
  const d = part.data as { type: string; data?: Uint8Array | string; url?: URL; text?: string };
  if (d.type === "text" && d.text !== undefined) return { type: "input_text", text: d.text };
  const isImage = part.mediaType.startsWith("image");
  if (d.type === "url" && d.url) {
    return isImage ? { type: "input_image", image_url: d.url.toString(), detail: "auto" } : { type: "input_text", text: `Datei: ${d.url.toString()}` };
  }
  if (d.type === "data" && d.data !== undefined) {
    const b64 = toBase64(d.data);
    const mt = part.mediaType.includes("/") ? part.mediaType : isImage ? "image/png" : "application/octet-stream";
    if (isImage) return { type: "input_image", image_url: `data:${mt};base64,${b64}`, detail: "auto" };
    return { type: "input_file", filename: part.filename ?? "datei", file_data: `data:${mt};base64,${b64}` };
  }
  return null;
}

function toolOutputText(output: unknown): string {
  const o = output as { type: string; value?: unknown; reason?: string };
  switch (o.type) {
    case "text":
    case "error-text":
      return String(o.value ?? "");
    case "json":
    case "error-json":
      return JSON.stringify(o.value ?? null);
    case "execution-denied":
      return `Ausführung abgelehnt${o.reason ? `: ${o.reason}` : ""}`;
    case "content":
      return (o.value as Array<{ type: string; text?: string }>)
        .map((p) => (p.type === "text" ? (p.text ?? "") : `[${p.type}]`))
        .join("\n");
    default:
      return JSON.stringify(o);
  }
}

export function convertPrompt(prompt: LanguageModelV4Prompt): InputItem[] {
  const items: InputItem[] = [];
  for (const msg of prompt) {
    if (msg.role === "system") {
      items.push({ type: "message", role: "developer", content: [{ type: "input_text", text: msg.content }] });
    } else if (msg.role === "user") {
      const content = msg.content
        .map((p) => (p.type === "text" ? { type: "input_text", text: p.text } : fileToContent(p)))
        .filter((c): c is InputItem => c !== null);
      if (content.length) items.push({ type: "message", role: "user", content });
    } else if (msg.role === "assistant") {
      for (const p of msg.content) {
        if (p.type === "text") {
          if (p.text) items.push({ type: "message", role: "assistant", content: [{ type: "output_text", text: p.text }] });
        } else if (p.type === "reasoning") {
          const meta = (p.providerOptions?.chatgpt ?? {}) as { encryptedContent?: string };
          if (meta.encryptedContent) {
            items.push({
              type: "reasoning",
              summary: p.text ? [{ type: "summary_text", text: p.text }] : [],
              encrypted_content: meta.encryptedContent,
            });
          }
        } else if (p.type === "tool-call") {
          items.push({
            type: "function_call",
            call_id: p.toolCallId,
            name: p.toolName,
            arguments: typeof p.input === "string" ? p.input : JSON.stringify(p.input ?? {}),
          });
        } else if (p.type === "tool-result") {
          items.push({ type: "function_call_output", call_id: p.toolCallId, output: toolOutputText(p.output) });
        }
      }
    } else if (msg.role === "tool") {
      for (const p of msg.content) {
        if (p.type === "tool-result") items.push({ type: "function_call_output", call_id: p.toolCallId, output: toolOutputText(p.output) });
      }
    }
  }
  return items;
}

const effortMap: Record<string, string | undefined> = {
  none: "minimal",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "high",
  max: "high",
};

function emptyUsage(): LanguageModelV4Usage {
  return {
    inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: undefined, text: undefined, reasoning: undefined },
  };
}

type RawUsage = {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  output_tokens_details?: { reasoning_tokens?: number };
};

function mapUsage(u: RawUsage | undefined): LanguageModelV4Usage {
  if (!u) return emptyUsage();
  const cached = u.input_tokens_details?.cached_tokens ?? 0;
  const reasoning = u.output_tokens_details?.reasoning_tokens ?? 0;
  return {
    inputTokens: {
      total: u.input_tokens,
      noCache: u.input_tokens !== undefined ? u.input_tokens - cached : undefined,
      cacheRead: cached,
      cacheWrite: u.input_tokens_details?.cache_write_tokens,
    },
    outputTokens: {
      total: u.output_tokens,
      text: u.output_tokens !== undefined ? u.output_tokens - reasoning : undefined,
      reasoning,
    },
    raw: u as never,
  };
}

async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const chunk = buffer.slice(0, sep);
        buffer = buffer.slice(sep).replace(/^\r?\n\r?\n/, "");
        const data = chunk
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (!data || data === "[DONE]") continue;
        try {
          yield JSON.parse(data) as Record<string, unknown>;
        } catch {
          continue;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export class ChatGptLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = "v4" as const;
  readonly provider = "chatgpt";
  readonly supportedUrls = { "image/*": [/^https?:\/\/.*$/] };

  constructor(
    readonly modelId: string,
    private readonly transport: ChatGptTransport,
    private readonly cacheKey: string,
  ) {}

  private buildBody(options: LanguageModelV4CallOptions): { body: Record<string, unknown>; warnings: SharedV4Warning[] } {
    const warnings: SharedV4Warning[] = [];
    for (const k of ["temperature", "topP", "topK", "presencePenalty", "frequencyPenalty", "seed", "stopSequences"] as const) {
      if (options[k] !== undefined) warnings.push({ type: "unsupported", feature: k });
    }
    const tools = (options.tools ?? [])
      .filter((t) => t.type === "function")
      .map((t) => ({ type: "function", name: t.name, description: t.description ?? "", parameters: t.inputSchema, strict: false }));
    let toolChoice: unknown = "auto";
    if (options.toolChoice?.type === "none") toolChoice = "none";
    else if (options.toolChoice?.type === "required") toolChoice = "required";
    else if (options.toolChoice?.type === "tool") toolChoice = { type: "function", name: options.toolChoice.toolName };
    const effort = options.reasoning && options.reasoning !== "provider-default" ? effortMap[options.reasoning] : undefined;
    const body: Record<string, unknown> = {
      model: this.modelId,
      stream: true,
      store: false,
      input: convertPrompt(options.prompt),
      tool_choice: toolChoice,
      parallel_tool_calls: true,
      reasoning: { ...(effort ? { effort } : {}), summary: "auto" },
      include: ["reasoning.encrypted_content"],
      prompt_cache_key: this.cacheKey,
    };
    if (tools.length) body.tools = tools;
    if (options.responseFormat?.type === "json" && options.responseFormat.schema) {
      body.text = { format: { type: "json_schema", strict: false, schema: options.responseFormat.schema, name: options.responseFormat.name ?? "output" } };
    }
    return { body, warnings };
  }

  async doStream(options: LanguageModelV4CallOptions): Promise<LanguageModelV4StreamResult> {
    const { body, warnings } = this.buildBody(options);
    const res = await this.transport.postResponses(body, options.abortSignal);
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      throw new Error(`ChatGPT Anfrage fehlgeschlagen (${res.status}): ${text.slice(0, 800)}`);
    }
    const events = sseEvents(res.body);
    const modelId = this.modelId;
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async start(controller) {
        controller.enqueue({ type: "stream-start", warnings });
        const callIds = new Map<string, { callId: string; name: string }>();
        const openText = new Set<string>();
        const openReasoning = new Set<string>();
        let sawToolCall = false;
        let finished = false;
        try {
          for await (const ev of events) {
            const type = String(ev.type ?? "");
            if (type === "response.created") {
              const r = (ev.response ?? {}) as { id?: string; model?: string; created_at?: number };
              controller.enqueue({
                type: "response-metadata",
                id: r.id,
                modelId: r.model ?? modelId,
                timestamp: r.created_at ? new Date(r.created_at * 1000) : new Date(),
              });
            } else if (type === "response.output_item.added") {
              const item = (ev.item ?? {}) as { id?: string; type?: string; call_id?: string; name?: string };
              const itemId = item.id ?? randomUUID();
              if (item.type === "message") {
                openText.add(itemId);
                controller.enqueue({ type: "text-start", id: itemId });
              } else if (item.type === "function_call" && item.call_id && item.name) {
                callIds.set(itemId, { callId: item.call_id, name: item.name });
                controller.enqueue({ type: "tool-input-start", id: item.call_id, toolName: item.name });
              } else if (item.type === "reasoning") {
                openReasoning.add(itemId);
                controller.enqueue({ type: "reasoning-start", id: itemId });
              }
            } else if (type === "response.output_text.delta") {
              const id = String(ev.item_id ?? "");
              if (!openText.has(id)) {
                openText.add(id);
                controller.enqueue({ type: "text-start", id });
              }
              controller.enqueue({ type: "text-delta", id, delta: String(ev.delta ?? "") });
            } else if (type === "response.function_call_arguments.delta") {
              const c = callIds.get(String(ev.item_id ?? ""));
              if (c) controller.enqueue({ type: "tool-input-delta", id: c.callId, delta: String(ev.delta ?? "") });
            } else if (type === "response.reasoning_summary_text.delta") {
              const id = String(ev.item_id ?? "");
              if (!openReasoning.has(id)) {
                openReasoning.add(id);
                controller.enqueue({ type: "reasoning-start", id });
              }
              controller.enqueue({ type: "reasoning-delta", id, delta: String(ev.delta ?? "") });
            } else if (type === "response.reasoning_summary_part.done") {
              const id = String(ev.item_id ?? "");
              if (openReasoning.has(id)) controller.enqueue({ type: "reasoning-delta", id, delta: "\n\n" });
            } else if (type === "response.output_item.done") {
              const item = (ev.item ?? {}) as { id?: string; type?: string; call_id?: string; name?: string; arguments?: string; encrypted_content?: string };
              const itemId = item.id ?? "";
              if (item.type === "message") {
                if (openText.delete(itemId)) controller.enqueue({ type: "text-end", id: itemId });
              } else if (item.type === "function_call" && item.call_id && item.name) {
                sawToolCall = true;
                controller.enqueue({ type: "tool-input-end", id: item.call_id });
                controller.enqueue({ type: "tool-call", toolCallId: item.call_id, toolName: item.name, input: item.arguments || "{}" });
              } else if (item.type === "reasoning") {
                if (!openReasoning.has(itemId)) controller.enqueue({ type: "reasoning-start", id: itemId });
                openReasoning.delete(itemId);
                controller.enqueue({
                  type: "reasoning-end",
                  id: itemId,
                  providerMetadata: item.encrypted_content ? { chatgpt: { encryptedContent: item.encrypted_content } } : undefined,
                });
              }
            } else if (type === "response.completed" || type === "response.incomplete") {
              const r = (ev.response ?? {}) as { usage?: RawUsage; incomplete_details?: { reason?: string } };
              for (const id of openText) controller.enqueue({ type: "text-end", id });
              openText.clear();
              let finishReason: LanguageModelV4FinishReason = { unified: sawToolCall ? "tool-calls" : "stop", raw: type };
              if (type === "response.incomplete") {
                const reason = r.incomplete_details?.reason ?? "incomplete";
                finishReason = { unified: reason === "max_output_tokens" ? "length" : reason === "content_filter" ? "content-filter" : "other", raw: reason };
              }
              controller.enqueue({ type: "finish", usage: mapUsage(r.usage), finishReason });
              finished = true;
            } else if (type === "response.failed" || type === "error") {
              const r = (ev.response ?? {}) as { error?: { message?: string; code?: string } };
              const message = r.error?.message ?? (ev.message as string | undefined) ?? "Unbekannter Fehler";
              controller.enqueue({ type: "error", error: new Error(`ChatGPT: ${message}${r.error?.code ? ` (${r.error.code})` : ""}`) });
              controller.enqueue({ type: "finish", usage: emptyUsage(), finishReason: { unified: "error", raw: type } });
              finished = true;
            }
          }
          if (!finished) {
            controller.enqueue({ type: "error", error: new Error("Stream wurde vor response.completed geschlossen") });
            controller.enqueue({ type: "finish", usage: emptyUsage(), finishReason: { unified: "interrupted", raw: undefined } });
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return { stream, request: { url: `${this.transport.baseUrl}/responses`, body } };
  }

  async doGenerate(options: LanguageModelV4CallOptions): Promise<LanguageModelV4GenerateResult> {
    const { stream, request } = await this.doStream(options);
    const content: LanguageModelV4Content[] = [];
    const texts = new Map<string, number>();
    const reasonings = new Map<string, number>();
    let usage = emptyUsage();
    let finishReason: LanguageModelV4FinishReason = { unified: "other", raw: undefined };
    const reader = stream.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.type === "text-start") {
        texts.set(value.id, content.push({ type: "text", text: "" }) - 1);
      } else if (value.type === "text-delta") {
        const i = texts.get(value.id);
        const c = i !== undefined ? content[i] : undefined;
        if (c?.type === "text") c.text += value.delta;
      } else if (value.type === "reasoning-start") {
        reasonings.set(value.id, content.push({ type: "reasoning", text: "" }) - 1);
      } else if (value.type === "reasoning-delta") {
        const i = reasonings.get(value.id);
        const c = i !== undefined ? content[i] : undefined;
        if (c?.type === "reasoning") c.text += value.delta;
      } else if (value.type === "reasoning-end") {
        const i = reasonings.get(value.id);
        const c = i !== undefined ? content[i] : undefined;
        if (c?.type === "reasoning" && value.providerMetadata) c.providerMetadata = value.providerMetadata;
      } else if (value.type === "tool-call") {
        content.push(value);
      } else if (value.type === "finish") {
        usage = value.usage;
        finishReason = value.finishReason;
      } else if (value.type === "error") {
        throw value.error instanceof Error ? value.error : new Error(String(value.error));
      }
    }
    return { content, finishReason, usage, warnings: [], request };
  }
}
