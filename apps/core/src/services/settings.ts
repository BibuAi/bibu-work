import { eq } from "drizzle-orm";
import { appSettings, userSettings } from "@bibu/db";
import {
  defaultNotificationPrefs,
  type ModelPrice,
  type MonitorSettings,
  type NotificationPrefs,
  type PermissionMode,
  type ProviderId,
} from "@bibu/shared";
import { db, sysDb } from "../db";
import { env } from "../env";
import { decryptOptional } from "../crypto";

export type ModelSettings = {
  anthropicApiKeyEnc: string | null;
  openaiBaseUrl: string | null;
  openaiApiKeyEnc: string | null;
  defaultProvider: ProviderId | null;
  defaultModels: { anthropic: string; openai: string; chatgpt: string | null };
  allowUserKeys: boolean;
  prices: Record<string, ModelPrice>;
  monitor: MonitorSettings;
};

const defaultMonitor: MonitorSettings = {
  maxSteps: 60,
  maxStepCostUsd: 2,
  maxJobCostUsd: 10,
  maxConsecutiveErrors: 4,
  maxRepeatedCalls: 4,
};

async function getRaw<T>(key: string): Promise<T | null> {
  const [row] = await sysDb.select().from(appSettings).where(eq(appSettings.key, key));
  return row ? (row.value as T) : null;
}

export async function setRaw(key: string, value: unknown): Promise<void> {
  await sysDb
    .insert(appSettings)
    .values({ key, value: value as object })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: value as object, updatedAt: new Date() } });
}

export async function getModelSettings(): Promise<ModelSettings> {
  const stored = (await getRaw<Partial<ModelSettings>>("models")) ?? {};
  return {
    anthropicApiKeyEnc: stored.anthropicApiKeyEnc ?? null,
    openaiBaseUrl: stored.openaiBaseUrl ?? null,
    openaiApiKeyEnc: stored.openaiApiKeyEnc ?? null,
    defaultProvider: stored.defaultProvider ?? env.DEFAULT_PROVIDER ?? null,
    defaultModels: {
      anthropic: stored.defaultModels?.anthropic || env.DEFAULT_MODEL_ANTHROPIC,
      openai: stored.defaultModels?.openai || env.DEFAULT_MODEL_OPENAI,
      chatgpt: stored.defaultModels?.chatgpt || env.DEFAULT_MODEL_CHATGPT || null,
    },
    allowUserKeys: stored.allowUserKeys ?? true,
    prices: stored.prices ?? {},
    monitor: { ...defaultMonitor, ...(stored.monitor ?? {}) },
  };
}

export async function saveModelSettings(next: ModelSettings): Promise<void> {
  await setRaw("models", next);
}

export function instanceAnthropicKey(s: ModelSettings): string | null {
  return decryptOptional(s.anthropicApiKeyEnc) ?? env.ANTHROPIC_API_KEY ?? null;
}

export function instanceOpenAI(s: ModelSettings): { baseUrl: string | null; apiKey: string | null } {
  return {
    baseUrl: s.openaiBaseUrl ?? env.OPENAI_BASE_URL ?? null,
    apiKey: decryptOptional(s.openaiApiKeyEnc) ?? env.OPENAI_API_KEY ?? null,
  };
}

export type ResolvedUserSettings = {
  provider: ProviderId | null;
  model: string | null;
  anthropicApiKey: string | null;
  openaiBaseUrl: string | null;
  openaiApiKey: string | null;
  memoryEnabled: boolean;
  defaultPermissionMode: PermissionMode;
  notifications: NotificationPrefs;
};

export async function getUserSettings(userId: string): Promise<ResolvedUserSettings> {
  const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  return {
    provider: (row?.provider as ProviderId | null) ?? null,
    model: row?.model ?? null,
    anthropicApiKey: decryptOptional(row?.anthropicApiKeyEnc),
    openaiBaseUrl: row?.openaiBaseUrl ?? null,
    openaiApiKey: decryptOptional(row?.openaiApiKeyEnc),
    memoryEnabled: row?.memoryEnabled ?? true,
    defaultPermissionMode: (row?.defaultPermissionMode as PermissionMode | undefined) ?? "text",
    notifications: { ...defaultNotificationPrefs, ...(row?.notifications ?? {}) },
  };
}

export async function ensureUserSettings(userId: string): Promise<void> {
  await sysDb.insert(userSettings).values({ userId }).onConflictDoNothing();
}

export async function getRawSetting<T>(key: string): Promise<T | null> {
  return getRaw<T>(key);
}
