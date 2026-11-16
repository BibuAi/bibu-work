import { auditLog } from "@bibu/db";
import { decide, policyLabel, type RuleHit } from "@bibu/shared";
import { db } from "../db";
import { log } from "../log";
import { killState } from "../services/killswitch";
import { consumeApproval, policyLayers } from "../services/policy";
import { createApproval } from "../services/approvals";
import type { ToolContext, ToolDef, ToolResult } from "./types";
import { truncate } from "./types";

export type ToolCall = { toolCallId: string; toolName: string; input: unknown };

export type BrokerVerdict =
  | { decision: "allow"; via: "policy" | "approval" }
  | { decision: "deny"; reason: string }
  | { decision: "ask"; hits: RuleHit[]; askKeys: string[] };

export type PermissionBroker = (ctx: ToolContext, tool: ToolDef, input: unknown) => Promise<BrokerVerdict>;

export const policyBroker: PermissionBroker = async (ctx, tool, input) => {
  const kill = await killState(ctx.userId);
  if (kill.active) return { decision: "deny", reason: kill.reason ?? "Kill Switch aktiv" };
  if (await consumeApproval(ctx.threadId, ctx.toolCallId)) return { decision: "allow", via: "approval" };
  const hits = tool.classify ? tool.classify(input, ctx) : [];
  const outcome = decide(tool.name, hits, await policyLayers(ctx.userId, ctx.threadId));
  if (outcome.decision === "deny") return { decision: "deny", reason: `Durch Richtlinie verboten: ${outcome.denyKeys.map(policyLabel).join(", ")}` };
  if (outcome.decision === "ask") return { decision: "ask", hits, askKeys: outcome.askKeys };
  return { decision: "allow", via: "policy" };
};

let broker: PermissionBroker = policyBroker;

export function setPermissionBroker(next: PermissionBroker): void {
  broker = next;
}

export async function executeTool(ctx: ToolContext, call: ToolCall, tools: Map<string, ToolDef>): Promise<ToolResult> {
  const started = Date.now();
  const tool = tools.get(call.toolName);
  let result: ToolResult;
  let decision: string;
  const scoped: ToolContext = { ...ctx, toolCallId: call.toolCallId };
  if (!tool) {
    decision = "unknown";
    result = { output: `Werkzeug ${call.toolName} ist in diesem Thread nicht verfügbar.`, isError: true };
  } else {
    const parsed = tool.schema.safeParse(call.input);
    if (!parsed.success) {
      decision = "invalid";
      result = {
        output: `Ungültige Eingabe für ${tool.name}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "eingabe"}: ${i.message}`).join("; ")}`,
        isError: true,
      };
    } else {
      const verdict = await broker(scoped, tool, parsed.data);
      decision = verdict.decision === "allow" && verdict.via === "approval" ? "approved" : verdict.decision;
      if (verdict.decision === "deny") {
        result = { output: `Abgelehnt: ${verdict.reason}`, isError: true };
      } else if (verdict.decision === "ask") {
        const approval = await createApproval(scoped, tool, parsed.data, verdict.hits, verdict.askKeys);
        result = { output: `Wartet auf Freigabe: ${approval.title}`, awaiting: { approvalId: approval.id } };
      } else {
        try {
          result = await tool.execute(parsed.data, scoped);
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
      status: result.awaiting ? "pending" : result.isError ? "error" : "ok",
      durationMs,
    })
    .catch((err) => log.error({ err }, "audit_log Eintrag fehlgeschlagen"));
  return result;
}
