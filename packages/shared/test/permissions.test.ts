import { describe, expect, it } from "vitest";
import { costUsd, modeAllows, toolCategoryMinMode } from "@bibu/shared";

describe("modeAllows", () => {
  it("ordnet die Stufen streng", () => {
    expect(modeAllows("text", "browser")).toBe(false);
    expect(modeAllows("browser", "full")).toBe(false);
    expect(modeAllows("full", "text")).toBe(true);
  });
  it("bietet Shell erst im Mode Voll an", () => {
    expect(modeAllows("browser", toolCategoryMinMode.shell)).toBe(false);
    expect(modeAllows("full", toolCategoryMinMode.shell)).toBe(true);
    expect(modeAllows("text", toolCategoryMinMode.browser)).toBe(false);
  });
});

describe("costUsd", () => {
  it("rechnet Listenpreise und Cache Rabatt", () => {
    expect(costUsd("claude-opus-5-5", { inputTokens: 1_000_000, outputTokens: 0 })).toBeCloseTo(4);
    expect(costUsd("claude-opus-5-5", { inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 1_000_000 })).toBeCloseTo(0.2);
  });
});
