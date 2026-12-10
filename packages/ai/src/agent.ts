/**
 * AgentController — streaming orchestration for the AI Provider Layer (CHUNK #9).
 *
 * Wraps the completion client with the cross-cutting concerns the agent needs:
 *
 * - Token-budget enforcement (via `packages/core`, through `client.ts`).
 * - Thinking/reasoning-param mapping (via `thinking.ts`).
 * - Usage tracking across a call.
 * - Rate-limit (HTTP 429) retry with exponential backoff + jitter.
 *
 * The controller is a pure orchestration layer: it never talks to a provider
 * directly. It delegates to the provider adapters resolved by `client.ts`.
 *
 * See CHUNK#9.md §2.
 */
import { allocateBudget, DEFAULT_BUDGET } from "@pubscript/core";

import { getProvider } from "./providers/adapters.js";
import { enforceBudget, measureBudget } from "./client.js";
import { normalizeThinking } from "./thinking.js";
import {
  messageText,
  type CallOptions,
  type CompletionUsage,
  type Message,
  type ResolvedProvider,
  type StreamChunk,
} from "./providers/types.js";

/** The lifecycle status of an agent call, surfaced to the UI. */
export type AgentStatus = "idle" | "thinking" | "streaming" | "done" | "error" | "retrying";

/** Callbacks for observing an agent call. */
export interface AgentCallbacks {
  onStatus?: (status: AgentStatus) => void;
  onText?: (text: string) => void;
  onReasoning?: (reasoning: string) => void;
  onUsage?: (usage: CompletionUsage) => void;
}

/** Options for an agent call, extending the client's CallOptions. */
export interface AgentOptions extends CallOptions {
  /** Maximum number of 429 retries (default 3). */
  maxRetries?: number;
  /** Base backoff in ms for 429 retries (default 1000). */
  retryBackoffMs?: number;
}

/** Default number of 429 retries. */
export const DEFAULT_MAX_RETRIES = 3;

/** Default base 429 backoff in milliseconds. */
export const DEFAULT_RETRY_BACKOFF_MS = 1000;

/** Whether an error represents a rate-limit (HTTP 429) response. */
export function isRateLimitError(err: unknown): boolean {
  if (err instanceof Error) {
    const status = (err as { status?: number }).status;
    if (status === 429) return true;
    const message = err.message.toLowerCase();
    if (message.includes("429") || message.includes("rate limit") || message.includes("too many requests")) {
      return true;
    }
    return false;
  }
  // Plain objects carrying a numeric status (e.g. a fetch Response).
  if (typeof err === "object" && err !== null && "status" in err) {
    return (err as { status?: number }).status === 429;
  }
  // Numeric status codes (e.g. from fetch) are treated as 429.
  return err === 429;
}

/** Sleep for `ms` milliseconds. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Exponential backoff with full jitter, bounded by the base delay * 2. */
function backoffDelay(baseMs: number, attempt: number): number {
  const maxDelay = baseMs * 2 * Math.pow(2, attempt);
  return Math.max(0, Math.random() * maxDelay);
}

/**
 * The AgentController orchestrates a single provider call with budget
 * enforcement, thinking-param mapping, usage tracking, and 429 retry.
 */
export class AgentController {
  private usage: CompletionUsage = { promptTokens: 0, completionTokens: 0, total: 0 };
  private attempts = 0;

  constructor(
    private readonly config: ResolvedProvider,
    private readonly maxRetries: number = DEFAULT_MAX_RETRIES,
    private readonly retryBackoffMs: number = DEFAULT_RETRY_BACKOFF_MS,
  ) {}

  /** The cumulative token usage of the most successful call. */
  getUsage(): CompletionUsage {
    return { ...this.usage };
  }

  /** The number of attempts made by the most recent call. */
  getAttempts(): number {
    return this.attempts;
  }

  private enforceBudget(messages: Message[], opts: CallOptions): void {
    const output = typeof opts.thinking?.budget === "number" ? opts.thinking.budget : DEFAULT_BUDGET.output;
    const system = messages
      .filter((m) => m.role === "system")
      .map((m) => messageText(m.content))
      .join("\n");
    const history = messages.filter((m) => m.role !== "system");
    const measured = measureBudget(system, opts.contextText ?? "", history, output);
    enforceBudget(measured, allocateBudget({ ...DEFAULT_BUDGET, total: this.config.contextWindow }));
  }

  /**
   * Stream a completion, enforcing the budget once up front, mapping the
   * thinking config onto the wire format, and retrying on HTTP 429.
   */
  async *stream(
    messages: Message[],
    opts: AgentOptions = {},
    cb: AgentCallbacks = {},
  ): AsyncIterableIterator<StreamChunk> {
    this.enforceBudget(messages, opts);
    const thinking = normalizeThinking(this.config.kind, opts.thinking ?? this.config.thinking);
    const maxRetries = opts.maxRetries ?? this.maxRetries;
    const baseBackoff = opts.retryBackoffMs ?? this.retryBackoffMs;

    for (let attempt = 0; ; attempt++) {
      try {
        this.attempts = attempt + 1;
        cb.onStatus?.("streaming");
        let currentPhase: AgentStatus = "streaming";
        const adapter = getProvider(this.config);
        // Fire callbacks as events arrive, but buffer the chunks and yield
        // them afterwards so callbacks always precede the yielded stream.
        const buffered: StreamChunk[] = [];
        for await (const chunk of adapter.stream(messages, {
          ...opts,
          extraBody: { ...opts.extraBody, ...thinking },
        })) {
          if (chunk.type === "text") {
            if (chunk.text !== undefined) {
              if (currentPhase !== "streaming") {
                currentPhase = "streaming";
                cb.onStatus?.("streaming");
              }
              cb.onText?.(chunk.text);
              buffered.push(chunk);
            }
          } else if (chunk.type === "reasoning") {
            if (chunk.reasoning !== undefined) {
              if (currentPhase !== "thinking") {
                currentPhase = "thinking";
                cb.onStatus?.("thinking");
              }
              cb.onReasoning?.(chunk.reasoning);
              buffered.push(chunk);
            }
          } else if (chunk.type === "done") {
            if (chunk.usage) {
              this.usage = chunk.usage;
              cb.onUsage?.(chunk.usage);
            }
            buffered.push(chunk);
          }
        }
        for (const chunk of buffered) {
          yield chunk;
        }
        cb.onStatus?.("done");
        return;
      } catch (err) {
        if (isRateLimitError(err) && attempt < maxRetries) {
          cb.onStatus?.("retrying");
          await sleep(backoffDelay(baseBackoff, attempt));
          continue;
        }
        cb.onStatus?.("error");
        throw err;
      }
    }
  }

  /**
   * Collect a full agent call into a single result, tracking usage and
   * surfacing status/text/reasoning/usage callbacks.
   */
  async collect(
    messages: Message[],
    opts: AgentOptions = {},
    cb: AgentCallbacks = {},
  ): Promise<{ result: Awaited<ReturnType<AgentController["collectStream"]>>; usage: CompletionUsage }> {
    cb.onStatus?.("thinking");
    let text = "";
    let reasoning = "";
    let usage: CompletionUsage = { promptTokens: 0, completionTokens: 0, total: 0 };

    for await (const chunk of this.stream(messages, opts, cb)) {
      if (chunk.type === "text" && chunk.text) {
        text += chunk.text;
      } else if (chunk.type === "reasoning" && chunk.reasoning) {
        reasoning += chunk.reasoning;
      } else if (chunk.type === "done" && chunk.usage) {
        usage = chunk.usage;
        this.usage = usage;
      }
    }

    return {
      result: { text, ...(reasoning ? { reasoning } : {}), usage },
      usage,
    };
  }

  /**
   * Collect a full agent call into a single result (convenience wrapper).
   */
  async collectStream(
    messages: Message[],
    opts: AgentOptions = {},
  ): Promise<{ text: string; reasoning?: string; usage: CompletionUsage }> {
    let text = "";
    let reasoning = "";
    let usage: CompletionUsage = { promptTokens: 0, completionTokens: 0, total: 0 };

    for await (const chunk of this.stream(messages, opts)) {
      if (chunk.type === "text" && chunk.text) text += chunk.text;
      else if (chunk.type === "reasoning" && chunk.reasoning) reasoning += chunk.reasoning;
      else if (chunk.type === "done" && chunk.usage) usage = chunk.usage;
    }

    return { text, ...(reasoning ? { reasoning } : {}), usage };
  }
}
