/**
 * Thinking/reasoning parameter mapping.
 *
 * Different providers express the reasoning budget differently:
 *
 * - OpenAI-style (`openai-compatible`, `openrouter`): `reasoning_effort`
 *   (`"low" | "medium" | "high"`), optionally `max_tokens` for the reasoning
 *   budget.
 * - Anthropic: a `thinking` object `{ enabled: boolean, budget_tokens: number }`
 *   plus `thinking_budget` (must be <= 32768 and > 0).
 * - Google (Gemini): `reasoning_effort` + `thinking_budget`.
 *
 * This module normalizes the provider-agnostic `ThinkingConfig` into the
 * provider-specific wire format. See CHUNK#8.md §3.
 */

import type { ProviderKind, ThinkingConfig } from "./providers/types.js";

/** The maximum reasoning budget Anthropic accepts. */
const ANTHROPIC_MAX_THINKING_TOKENS = 32768;

/** Normalize a thinking config into the wire-format body fragment for a kind. */
export function normalizeThinking(
  kind: ProviderKind,
  thinking?: ThinkingConfig,
): Record<string, unknown> {
  if (!thinking?.enabled) {
    return {};
  }

  switch (kind) {
    case "anthropic":
      return normalizeAnthropicThinking(thinking);
    case "google":
      return normalizeGoogleThinking(thinking);
    case "openai-compatible":
    case "openrouter":
    default:
      return normalizeOpenAIThinking(thinking);
  }
}

/** OpenAI-style: `reasoning_effort` + optional `max_tokens`. */
function normalizeOpenAIThinking(thinking: ThinkingConfig): Record<string, unknown> {
  const effort = thinking.effort ?? "medium";
  const body: Record<string, unknown> = {
    reasoning_effort: effort,
  };
  if (typeof thinking.budget === "number") {
    body.max_tokens = thinking.budget;
  }
  return body;
}

/** Anthropic: `thinking` object + `thinking_budget`. */
function normalizeAnthropicThinking(thinking: ThinkingConfig): Record<string, unknown> {
  const budget =
    typeof thinking.budget === "number"
      ? Math.min(thinking.budget, ANTHROPIC_MAX_THINKING_TOKENS)
      : 2048;
  return {
    thinking: {
      enabled: true,
      budget_tokens: budget,
    },
    thinking_budget: budget,
  };
}

/** Google: `reasoning_effort` + `thinking_budget`. */
function normalizeGoogleThinking(thinking: ThinkingConfig): Record<string, unknown> {
  const effort = thinking.effort ?? "medium";
  const budget = typeof thinking.budget === "number" ? thinking.budget : 2048;
  return {
    reasoning_effort: effort,
    thinking_budget: budget,
  };
}

/**
 * Compute the reasoning budget (in tokens) to advertise to the budget engine,
 * so the output budget accounts for the reasoning spend. Returns 0 when
 * thinking is disabled.
 */
export function reasoningBudgetTokens(thinking?: ThinkingConfig): number {
  if (!thinking?.enabled) {
    return 0;
  }
  return typeof thinking.budget === "number" ? thinking.budget : 2048;
}

export interface ThinkTagSegment {
  kind: "text" | "reasoning";
  value: string;
}

const OPEN_TAGS = ["<think>", "<thought>"];
const CLOSE_TAGS = ["</think>", "</thought>"];

function longestTagPrefixSuffix(text: string, tags: string[]): number {
  const lower = text.toLowerCase();
  let best = 0;
  for (const tag of tags) {
    const maxLen = Math.min(tag.length - 1, lower.length);
    for (let len = maxLen; len >= 1; len--) {
      if (lower.endsWith(tag.slice(0, len)) && len > best) {
        best = len;
      }
    }
  }
  return best;
}

function findNextTag(
  text: string,
  tags: string[],
): { index: number; length: number } | null {
  const lower = text.toLowerCase();
  let bestIdx = -1;
  let bestLen = 0;
  for (const tag of tags) {
    const idx = lower.indexOf(tag);
    if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
      bestIdx = idx;
      bestLen = tag.length;
    }
  }
  return bestIdx === -1 ? null : { index: bestIdx, length: bestLen };
}

/**
 * Stateful streaming splitter for inline `<think>...</think>` / `<thought>...</thought>`
 * blocks emitted inside `content` tokens by local reasoning models (DeepSeek-R1,
 * Qwen3, QwQ, llama.cpp, Ollama, etc.). Handles tags split across chunk boundaries.
 */
export class ThinkTagParser {
  private inThink = false;
  private pending = "";

  push(chunk: string): ThinkTagSegment[] {
    if (!chunk) return [];
    // Fast path when no tag is active or starting
    if (!this.inThink && !this.pending && !chunk.includes("<")) {
      return [{ kind: "text", value: chunk }];
    }

    const out: ThinkTagSegment[] = [];
    let buf = this.pending + chunk;
    this.pending = "";

    while (buf.length > 0) {
      const targetTags = this.inThink ? CLOSE_TAGS : OPEN_TAGS;
      const found = findNextTag(buf, targetTags);
      if (found) {
        if (found.index > 0) {
          out.push({
            kind: this.inThink ? "reasoning" : "text",
            value: buf.slice(0, found.index),
          });
        }
        this.inThink = !this.inThink;
        buf = buf.slice(found.index + found.length);
        continue;
      }

      const holdLen = longestTagPrefixSuffix(buf, targetTags);
      const emitEnd = buf.length - holdLen;
      if (emitEnd > 0) {
        out.push({
          kind: this.inThink ? "reasoning" : "text",
          value: buf.slice(0, emitEnd),
        });
      }
      this.pending = holdLen > 0 ? buf.slice(emitEnd) : "";
      break;
    }

    return out;
  }

  flush(): ThinkTagSegment[] {
    if (!this.pending) return [];
    const value = this.pending;
    this.pending = "";
    return [{ kind: this.inThink ? "reasoning" : "text", value }];
  }
}

/** Split a complete string into combined `{ text, reasoning }` using `<think>`/`<thought>` tags. */
export function splitThinkTags(raw: string): { text: string; reasoning: string } {
  const parser = new ThinkTagParser();
  const segments = [...parser.push(raw), ...parser.flush()];
  let text = "";
  let reasoning = "";
  for (const seg of segments) {
    if (seg.kind === "reasoning") reasoning += seg.value;
    else text += seg.value;
  }
  return { text, reasoning };
}
