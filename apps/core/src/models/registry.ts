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
  const [row] = await db.select({ userId: chatgptTokens.userId }).from(chatgptTokens).where(eq(chatgptTokens.userId, userId));
  return Boolean(row);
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

export async function resolveModel(userId: string, cacheKey: string): Promise<ResolvedModel> {
  const [us, ms] = await Promise.all([getUserSettings(userId), getModelSettings()]);
  const { provider, reason } = await effectiveProvider(userId);
  if (!provider) throw new ModelConfigError(reason ?? "Kein Modell verfügbar");
  const sameProvider = us.provider === provider;
  if (provider === "chatgpt") {
    let modelId = (sameProvider && us.model) || ms.defaultModels.chatgpt;
    if (!modelId) {
      const models = await listChatgptModels(userId).catch(() => []);
      modelId = models[0]?.id ?? null;
    }
    if (!modelId) throw new ModelConfigError("Kein ChatGPT Modell gefunden. Bitte ein Modell in den Einstellungen eintragen.");
    return { provider, modelId, model: new ChatGptLanguageModel(modelId, chatgptTransportFactory(userId, cacheKey), cacheKey) };
  }
  if (provider === "anthropic") {
    const apiKey = (ms.allowUserKeys && us.anthropicApiKey) || instanceAnthropicKey(ms);
    if (!apiKey) throw new ModelConfigError("Kein Anthropic API Schlüssel hinterlegt");
    const modelId = (sameProvider && us.model) || ms.defaultModels.anthropic;
    return { provider, modelId, model: createAnthropic({ apiKey })(modelId) };
  }
  const inst = instanceOpenAI(ms);
  const userOwn = ms.allowUserKeys && us.openaiBaseUrl;
  const baseURL = (userOwn ? us.openaiBaseUrl : inst.baseUrl) ?? "";
  const apiKey = (userOwn ? us.openaiApiKey : inst.apiKey) ?? undefined;
  const modelId = (sameProvider && us.model) || ms.defaultModels.openai;
  const p = createOpenAICompatible({ name: "openai-compatible", baseURL, apiKey, includeUsage: true });
  return { provider, modelId, model: p.chatModel(modelId) };
}
