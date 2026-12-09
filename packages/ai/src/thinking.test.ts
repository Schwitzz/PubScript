import { describe, expect, it } from "vitest";

import { normalizeThinking, reasoningBudgetTokens, splitThinkTags, ThinkTagParser } from "./index.js";
import type { ThinkingConfig } from "./index.js";

describe("normalizeThinking", () => {
  it("returns an empty object when thinking is disabled", () => {
    expect(normalizeThinking("openai-compatible", { enabled: false })).toEqual({});
    expect(normalizeThinking("openai-compatible", undefined)).toEqual({});
  });

  describe("openai-compatible", () => {
    it("maps effort to reasoning_effort", () => {
      const cfg: ThinkingConfig = { enabled: true, effort: "high" };
      expect(normalizeThinking("openai-compatible", cfg)).toEqual({
        reasoning_effort: "high",
      });
    });

    it("defaults effort to medium", () => {
      const cfg: ThinkingConfig = { enabled: true };
      expect(normalizeThinking("openai-compatible", cfg)).toEqual({
        reasoning_effort: "medium",
      });
    });

    it("adds max_tokens when a budget is set", () => {
      const cfg: ThinkingConfig = { enabled: true, budget: 4096 };
      expect(normalizeThinking("openai-compatible", cfg)).toEqual({
        reasoning_effort: "medium",
        max_tokens: 4096,
      });
    });
  });

  describe("openrouter", () => {
    it("maps effort to reasoning_effort", () => {
      const cfg: ThinkingConfig = { enabled: true, effort: "low" };
      expect(normalizeThinking("openrouter", cfg)).toEqual({
        reasoning_effort: "low",
      });
    });
  });

  describe("anthropic", () => {
    it("emits a thinking object and thinking_budget", () => {
      const cfg: ThinkingConfig = { enabled: true, budget: 4096 };
      const result = normalizeThinking("anthropic", cfg);
      expect(result).toEqual({
        thinking: { enabled: true, budget_tokens: 4096 },
        thinking_budget: 4096,
      });
    });

    it("caps the budget at the Anthropic maximum", () => {
      const cfg: ThinkingConfig = { enabled: true, budget: 100_000 };
      const result = normalizeThinking("anthropic", cfg) as {
        thinking: { budget_tokens: number };
      };
      expect(result.thinking.budget_tokens).toBe(32768);
    });

    it("defaults the budget when unset", () => {
      const cfg: ThinkingConfig = { enabled: true };
      const result = normalizeThinking("anthropic", cfg) as {
        thinking: { budget_tokens: number };
      };
      expect(result.thinking.budget_tokens).toBe(2048);
    });
  });

  describe("google", () => {
    it("emits reasoning_effort and thinking_budget", () => {
      const cfg: ThinkingConfig = { enabled: true, effort: "high", budget: 1024 };
      const result = normalizeThinking("google", cfg);
      expect(result).toEqual({
        reasoning_effort: "high",
        thinking_budget: 1024,
      });
    });
  });
});

describe("reasoningBudgetTokens", () => {
  it("returns 0 when thinking is disabled", () => {
    expect(reasoningBudgetTokens({ enabled: false })).toBe(0);
    expect(reasoningBudgetTokens(undefined)).toBe(0);
  });

  it("returns the configured budget", () => {
    expect(reasoningBudgetTokens({ enabled: true, budget: 4096 })).toBe(4096);
  });

  it("defaults to 2048 when unset", () => {
    expect(reasoningBudgetTokens({ enabled: true })).toBe(2048);
  });
});

describe("ThinkTagParser & splitThinkTags", () => {
  it("splits <think> blocks across arbitrary chunk boundaries", () => {
    const parser = new ThinkTagParser();
    const chunks = [
      "<thi",
      "nk>Inspecting ",
      "prose...</thi",
      "nk>Here is ",
      "the edit.",
    ];
    let reasoning = "";
    let text = "";
    for (const c of chunks) {
      for (const seg of parser.push(c)) {
        if (seg.kind === "reasoning") reasoning += seg.value;
        else text += seg.value;
      }
    }
    for (const seg of parser.flush()) {
      if (seg.kind === "reasoning") reasoning += seg.value;
      else text += seg.value;
    }
    expect(reasoning).toBe("Inspecting prose...");
    expect(text).toBe("Here is the edit.");
  });

  it("supports <thought> tags via splitThinkTags", () => {
    const res = splitThinkTags("<thought>Step 1</thought>Final prose");
    expect(res).toEqual({ reasoning: "Step 1", text: "Final prose" });
  });
});
