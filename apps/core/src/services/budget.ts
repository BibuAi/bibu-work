import { and, eq, gte, sql as dsql } from "drizzle-orm";
import { usage, userLimits } from "@bibu/db";
import { db } from "../db";

export function monthStart(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export type BudgetState = {
  usedCostUsd: number;
  usedTokens: number;
  limitCostUsd: number | null;
  limitTokens: number | null;
  exceeded: boolean;
  reason: string | null;
};

export async function budgetState(userId: string): Promise<BudgetState> {
  const [[sum], [limits]] = await Promise.all([
    db
      .select({
        cost: dsql<number>`coalesce(sum(${usage.costUsd}), 0)`.mapWith(Number),
        tokens: dsql<number>`coalesce(sum(${usage.inputTokens} + ${usage.outputTokens}), 0)`.mapWith(Number),
      })
      .from(usage)
      .where(and(eq(usage.userId, userId), gte(usage.createdAt, monthStart()))),
    db.select().from(userLimits).where(eq(userLimits.userId, userId)),
  ]);
  const usedCostUsd = sum?.cost ?? 0;
  const usedTokens = sum?.tokens ?? 0;
  const limitCostUsd = limits?.monthlyCostUsd ?? null;
  const limitTokens = limits?.monthlyTokens ?? null;
  let reason: string | null = null;
  if (limitCostUsd !== null && usedCostUsd >= limitCostUsd) {
    reason = `Dein monatliches Budget von ${limitCostUsd.toFixed(2)} $ ist erreicht (${usedCostUsd.toFixed(2)} $ verbraucht). Der Admin kann das Limit erhöhen.`;
  } else if (limitTokens !== null && usedTokens >= limitTokens) {
    reason = `Dein monatliches Limit von ${limitTokens.toLocaleString("de-DE")} Tokens ist erreicht. Der Admin kann das Limit erhöhen.`;
  }
  return { usedCostUsd, usedTokens, limitCostUsd, limitTokens, exceeded: reason !== null, reason };
}
