import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { eq } from "drizzle-orm";
import { chatgptTokens } from "@bibu/db";
import type { ProviderId } from "@bibu/shared";
import { db } from "../db";
import { getModelSettings, getUserSettings, instanceAnthropicKey, instanceOpenAI } from "../services/settings";
import { ChatGptLanguageModel } from "./chatgpt/model";
import { CodexBackendTransport, type ChatGptTransport } from "./chatgpt/transport";

export type ResolvedModel = { model: LanguageModelV4; provider: ProviderId; modelId: string };

export class ModelConfigError extends Error {}

export type ChatGptTransportFactory = (userId: string, sessionId: string) => ChatGptTransport;
let chatgptTransportFactory: ChatGptTransportFactory = (userId, sessionId) => new CodexBackendTransport(userId, sessionId);

export function setChatgptTransportFactory(factory: ChatGptTransportFactory): void {
  chatgptTransportFactory = factory;
}

const chatgptModelCache = new Map<string, { at: number; models: Array<{ id: string; name: string }> }>();

export async function listChatgptModels(userId: string): Promise<Array<{ id: string; name: string }>> {
  const cached = chatgptModelCache.get(userId);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.models;
  const models = await chatgptTransportFactory(userId, `models-${userId}`).listModels();
  chatgptModelCache.set(userId, { at: Date.now(), models });
  return models;
}

async function hasChatgpt(userId: string): Promise<boolean> {
  const [row] = await db.select({ source: chatgptTokens.source }).from(chatgptTokens).where(eq(chatgptTokens.userId, userId));
  return row?.source === "device";
}

export async function effectiveProvider(userId: string): Promise<{ provider: ProviderId | null; reason: string | null }> {
  const [us, ms] = await Promise.all([getUserSettings(userId), getModelSettings()]);
  const candidates: ProviderId[] = [];
  if (us.provider) candidates.push(us.provider);
  else {
    if (ms.defaultProvider) candidates.push(ms.defaultProvider);
    candidates.push("chatgpt", "anthropic", "openai");
  }
  for (const p of candidates) {
    if (p === "chatgpt" && (await hasChatgpt(userId))) return { provider: p, reason: null };
    if (p === "anthropic" && ((ms.allowUserKeys && us.anthropicApiKey) || instanceAnthropicKey(ms))) return { provider: p, reason: null };
    if (p === "openai") {
      const inst = instanceOpenAI(ms);
      const base = (ms.allowUserKeys && us.openaiBaseUrl) || inst.baseUrl;
      if (base) return { provider: p, reason: null };
    }
  }
  if (us.provider === "chatgpt") return { provider: null, reason: "Dein ChatGPT Konto ist nicht verbunden. Verbinde es in den Einstellungen." };
  if (us.provider) return { provider: null, reason: `Für den Anbieter ${us.provider} fehlt ein API Schlüssel oder eine Adresse.` };
  return { provider: null, reason: "Kein Modell eingerichtet. Verbinde dein ChatGPT Konto oder hinterlege einen API Schlüssel." };
}

export type ModelPreference = { provider?: ProviderId | null; model?: string | null };

async function providerUsable(userId: string, p: ProviderId): Promise<boolean> {
  const [us, ms] = await Promise.all([getUserSettings(userId), getModelSettings()]);
  if (p === "chatgpt") return hasChatgpt(userId);
  if (p === "anthropic") return Boolean((ms.allowUserKeys && us.anthropicApiKey) || instanceAnthropicKey(ms));
  return Boolean((ms.allowUserKeys && us.openaiBaseUrl) || instanceOpenAI(ms).baseUrl);
}

export async function availableProviders(userId: string): Promise<ProviderId[]> {
  const out: ProviderId[] = [];
  for (const p of ["chatgpt", "anthropic", "openai"] as const) if (await providerUsable(userId, p)) out.push(p);
  return out;
}

const anthropicModels = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"];

export async function listOpenaiModels(userId: string): Promise<Array<{ id: string; name: string }>> {
  const [us, ms] = await Promise.all([getUserSettings(userId), getModelSettings()]);
  const inst = instanceOpenAI(ms);
  const own = ms.allowUserKeys && us.openaiBaseUrl;
  const base = (own ? us.openaiBaseUrl : inst.baseUrl) ?? "";
  const key = own ? us.openaiApiKey : inst.apiKey;
  const res = await fetch(`${base.replace(/\/+$/, "")}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = (await res.json()) as { data?: Array<{ id: string }> };
  return (j.data ?? []).map((m) => ({ id: m.id, name: m.id }));
}

export async function modelsFor(userId: string, provider: ProviderId): Promise<Array<{ id: string; name: string }>> {
  const ms = await getModelSettings();
  if (provider === "chatgpt") return listChatgptModels(userId);
  if (provider === "anthropic") {
    const ids = [...new Set([ms.defaultModels.anthropic, ...anthropicModels])];
    return ids.map((id) => ({ id, name: id }));
  }
  return listOpenaiModels(userId).catch(() => [{ id: ms.defaultModels.openai, name: ms.defaultModels.openai }]);
}

export async function defaultModelFor(userId: string, provider: ProviderId): Promise<string | null> {
  const [us, ms] = await Promise.all([getUserSettings(userId), getModelSettings()]);
  if (us.provider === provider && us.model) return us.model;
  if (provider === "anthropic") return ms.defaultModels.anthropic;
  if (provider === "openai") return ms.defaultModels.openai;
  if (ms.defaultModels.chatgpt) return ms.defaultModels.chatgpt;
  const models = await listChatgptModels(userId).catch(() => []);
  return models[0]?.id ?? null;
}

export async function resolveModel(userId: string, cacheKey: string, pref: ModelPreference = {}): Promise<ResolvedModel> {
  const [us, ms] = await Promise.all([getUserSettings(userId), getModelSettings()]);
  let provider: ProviderId | null = null;
  if (pref.provider && (await providerUsable(userId, pref.provider))) provider = pref.provider;
  if (!provider) {
    const eff = await effectiveProvider(userId);
    if (!eff.provider) throw new ModelConfigError(eff.reason ?? "Kein Modell verfügbar");
    provider = eff.provider;
  }
  const chosen = pref.provider === provider && pref.model ? pref.model : null;
  const modelId = chosen ?? (await defaultModelFor(userId, provider));
  if (!modelId) throw new ModelConfigError("Kein Modell gefunden. Bitte ein Modell auswählen.");
  if (provider === "chatgpt") {
    return { provider, modelId, model: new ChatGptLanguageModel(modelId, chatgptTransportFactory(userId, cacheKey), cacheKey) };
  }
  if (provider === "anthropic") {
    const apiKey = (ms.allowUserKeys && us.anthropicApiKey) || instanceAnthropicKey(ms);
    if (!apiKey) throw new ModelConfigError("Kein Anthropic API Schlüssel hinterlegt");
    return { provider, modelId, model: createAnthropic({ apiKey })(modelId) };
  }
  const inst = instanceOpenAI(ms);
  const userOwn = ms.allowUserKeys && us.openaiBaseUrl;
  const baseURL = (userOwn ? us.openaiBaseUrl : inst.baseUrl) ?? "";
  const apiKey = (userOwn ? us.openaiApiKey : inst.apiKey) ?? undefined;
  const p = createOpenAICompatible({ name: "openai-compatible", baseURL, apiKey, includeUsage: true });
  return { provider, modelId, model: p.chatModel(modelId) };
}
