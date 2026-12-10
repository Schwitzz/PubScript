/**
 * Provider-agnostic types for the AI provider layer.
 *
 * These interfaces describe the *contract* between PubScript and any
 * OpenAI-compatible endpoint, independent of the concrete provider. The
 * adapters in `providers/adapters.ts` translate these into provider-specific
 * wire formats; the client in `client.ts` orchestrates them.
 *
 * See CHUNK#8.md §3.
 */

/** The family of a provider, which drives the wire-format translation. */
export type ProviderKind =
  | "openai-compatible"
  | "anthropic"
  | "google"
  | "openrouter";

/** Reasoning budget expressed either in tokens or at a coarse effort level. */
export type ThinkingEffort = "low" | "medium" | "high";

/**
 * Thinking/reasoning configuration. When enabled, the client maps `effort` or
 * `budget` onto the provider-specific wire format (see `thinking.ts`).
 */
export interface ThinkingConfig {
  enabled: boolean;
  /** Reasoning budget in tokens. Maps to `reasoning_effort` when omitted. */
  budget?: number;
  /** Coarse effort level. Maps to `reasoning_effort` on OpenAI-style APIs. */
  effort?: ThinkingEffort;
}

/** A provider configuration as stored in the project store. */
export interface ProviderConfig {
  id: string;
  kind: ProviderKind;
  /** Base URL of the endpoint (e.g. `https://api.openai.com/v1`). */
  baseUrl?: string;
  /** API key. Never logged or serialized to disk in plaintext. */
  apiKey?: string;
  /** Model id to request. */
  model: string;
  temperature?: number;
  maxTokens?: number;
  thinking?: ThinkingConfig;
  /** Context window in tokens, used by the budget engine. */
  contextWindow: number;
  /** Extra headers forwarded to the provider (e.g. OpenRouter referer). */
  headers?: Record<string, string>;
  /** `anthropic-api-version` or `openai` API version header. */
  apiVersion?: string;
}

/** A provider config with a resolved, non-optional `baseUrl`. */
export interface ResolvedProvider extends ProviderConfig {
  baseUrl: string;
}

/** A single multimodal content part (OpenAI-compatible wire shape). */
export type MessageContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

/** Message content: plain text or multimodal text + image parts. */
export type MessageContent = string | MessageContentPart[];

/** Extract the plain text portion of a message's content. */
export function messageText(content: MessageContent): string {
  if (typeof content === "string") return content;
  return content
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

/** Count how many image parts a message carries. */
export function countMessageImages(content: MessageContent): number {
  if (typeof content === "string") return 0;
  return content.filter((p) => p.type === "image_url").length;
}

/** A chat message supporting plain text or multimodal text + image parts. */
export interface Message {
  role: "system" | "user" | "assistant";
  content: MessageContent;
}

/** Options for a single completion call. */
export interface CallOptions {
  temperature?: number;
  maxTokens?: number;
  thinking?: ThinkingConfig;
  signal?: AbortSignal;
  /** Extra body params merged into the request (e.g. tools, metadata). */
  extraBody?: Record<string, unknown>;
  /** Retrieved context (world state) counted separately by the budget engine. */
  contextText?: string;
}

/** Token usage for a single completion. */
export interface CompletionUsage {
  promptTokens: number;
  completionTokens: number;
  total: number;
  /** Exact provider-reported generation throughput (e.g. llama.cpp timings). */
  tokensPerSec?: number | undefined;
  /** Prompt evaluation duration in ms when reported by local server. */
  promptMs?: number | undefined;
  /** Completion generation duration in ms when reported by local server. */
  completionMs?: number | undefined;
}

/** The kind of event emitted on a completion stream. */
export type StreamEventType = "text" | "reasoning" | "done";

/** A single chunk on a completion stream. */
export interface StreamChunk {
  type: StreamEventType;
  /** Text delta for `"text"`. */
  text?: string;
  /** Reasoning delta for `"reasoning"`. */
  reasoning?: string;
  /** Final usage, carried on the `"done"` chunk. */
  usage?: CompletionUsage;
}

/** The fully-assembled result of a non-streaming completion. */
export interface CompleteResult {
  text: string;
  reasoning?: string;
  usage: CompletionUsage;
}

/**
 * The interface every provider adapter implements. Adapters translate the
 * provider-agnostic `Message[]`/`CallOptions` into the provider's wire format
 * and yield `StreamChunk`s.
 */
export interface ProviderAdapter {
  readonly kind: ProviderKind;
  /** Stream a completion, yielding text/reasoning deltas then a final `done`. */
  stream(messages: Message[], opts: CallOptions): AsyncIterableIterator<StreamChunk>;
  /** Run a non-streaming completion (used for tool use and offline calls). */
  complete(messages: Message[], opts: CallOptions): Promise<CompleteResult>;
}
