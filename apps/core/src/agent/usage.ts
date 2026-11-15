import { usage } from "@bibu/db";
import { costUsd } from "@bibu/shared";
import { db } from "../db";
import { bus } from "../bus";
import { getModelSettings } from "../services/settings";
import type { StepUsage } from "./step";

export async function recordUsage(opts: {
  userId: string;
  threadId: string | null;
  jobId: string | null;
  projectId: string | null;
  provider: string;
  model: string;
  usage: StepUsage;
}): Promise<number> {
  const ms = await getModelSettings();
  const cost = costUsd(opts.model, opts.usage, ms.prices);
  if (opts.usage.inputTokens === 0 && opts.usage.outputTokens === 0) return 0;
  await db.insert(usage).values({
    userId: opts.userId,
    threadId: opts.threadId,
    jobId: opts.jobId,
    projectId: opts.projectId,
    provider: opts.provider,
    model: opts.model,
    inputTokens: opts.usage.inputTokens,
    cachedInputTokens: opts.usage.cachedInputTokens,
    outputTokens: opts.usage.outputTokens,
    costUsd: cost,
  });
  bus.user(opts.userId, { type: "usage.updated" });
  return cost;
}
