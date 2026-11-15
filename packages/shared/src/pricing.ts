export type ModelPrice = { input: number; output: number; cacheRead?: number };

export const defaultPrices: Record<string, ModelPrice> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

export const fallbackPrice: ModelPrice = { input: 2, output: 10 };

export function priceFor(model: string, overrides: Record<string, ModelPrice> = {}): ModelPrice {
  return overrides[model] ?? defaultPrices[model] ?? fallbackPrice;
}

export function costUsd(
  model: string,
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens?: number },
  overrides: Record<string, ModelPrice> = {},
): number {
  const p = priceFor(model, overrides);
  const cached = usage.cachedInputTokens ?? 0;
  const fresh = Math.max(0, usage.inputTokens - cached);
  const cacheRate = p.cacheRead ?? p.input * 0.1;
  return (fresh * p.input + cached * cacheRate + usage.outputTokens * p.output) / 1_000_000;
}
