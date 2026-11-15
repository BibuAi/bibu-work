import { auditLog } from "@bibu/db";
import { db } from "../db";
import { log } from "../log";
import type { ToolContext, ToolDef, ToolResult } from "./types";
import { truncate } from "./types";

export type ToolCall = { toolCallId: string; toolName: string; input: unknown };

export type BrokerDecision = { decision: "allow" } | { decision: "deny"; reason: string };

export type PermissionBroker = (ctx: ToolContext, tool: ToolDef, input: unknown) => Promise<BrokerDecision>;

let broker: PermissionBroker = async () => ({ decision: "allow" });

export function setPermissionBroker(next: PermissionBroker): void {
  broker = next;
}

export async function executeTool(ctx: ToolContext, call: ToolCall, tools: Map<string, ToolDef>): Promise<ToolResult> {
  const started = Date.now();
  const tool = tools.get(call.toolName);
  let result: ToolResult;
  let decision = "allow";
  if (!tool) {
    decision = "unknown";
    result = { output: `Werkzeug ${call.toolName} ist in diesem Thread nicht verfügbar.`, isError: true };
  } else {
    const verdict = await broker(ctx, tool, call.input);
    decision = verdict.decision;
    if (verdict.decision === "deny") {
      result = { output: `Abgelehnt: ${verdict.reason}`, isError: true };
    } else {
      const parsed = tool.schema.safeParse(call.input);
      if (!parsed.success) {
        result = {
          output: `Ungültige Eingabe für ${tool.name}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "eingabe"}: ${i.message}`).join("; ")}`,
          isError: true,
        };
      } else {
        try {
          result = await tool.execute(parsed.data, { ...ctx, toolCallId: call.toolCallId });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          log.warn({ err: message, tool: tool.name, threadId: ctx.threadId }, "Werkzeug fehlgeschlagen");
          result = { output: `Fehler: ${message}`, isError: true };
        }
      }
    }
  }
  const durationMs = Date.now() - started;
  await db
    .insert(auditLog)
    .values({
      userId: ctx.userId,
      threadId: ctx.threadId,
      jobId: ctx.jobId,
      tool: call.toolName,
      category: tool?.category ?? "unknown",
      permissionMode: ctx.mode,
      decision,
      input: call.input as object,
      output: truncate(result.output, 4000),
      status: result.isError ? "error" : "ok",
      durationMs,
    })
    .catch((err) => log.error({ err }, "audit_log Eintrag fehlgeschlagen"));
  return result;
}
