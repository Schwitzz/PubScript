/**
 * Provider adapters: translate the provider-agnostic contract into concrete
 * wire formats for OpenAI-compatible, Anthropic, Google (Gemini), and
 * OpenRouter endpoints.
 *
 * Each adapter implements `ProviderAdapter` (see `providers/types.ts`): a
 * `stream()` method that yields `StreamChunk`s and a `complete()` method for
 * non-streaming calls. See CHUNK#8.md §3.
 */

import { ProviderAuthError, UnknownProviderError } from "../errors.js";
import { fetchWithRetry, readSSEEvents } from "../http.js";
import { normalizeThinking } from "../thinking.js";
import type {
  CallOptions,
  CompletionUsage,
  Message,
  ProviderAdapter,
  ResolvedProvider,
} from "./types.js";

/** Normalize a raw provider usage object into our canonical shape. */
function normalizeUsage(usage: Record<string, unknown>): CompletionUsage {
  const promptTokens = (usage.prompt_tokens as number) ?? 0;
  const completionTokens =
    (usage.completion_tokens as number) ??
    (usage.completion_tokens_details as number) ??
    0;
  const total =
    (usage.total_tokens as number) ??
    promptTokens + completionTokens;
  return { promptTokens, completionTokens, total };
}

/** Build the auth + content-type headers for a provider. */
function buildHeaders(config: ResolvedProvider): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };

  if (config.kind === "anthropic") {
    if (config.apiKey) {
      headers["x-api-key"] = config.apiKey;
    }
    if (config.apiVersion) {
      headers["anthropic-api-version"] = config.apiVersion;
    }
  } else if (config.apiKey) {
    headers["authorization"] = `Bearer ${config.apiKey}`;
  }

  if (config.kind === "openrouter") {
    headers["HTTP-Referer"] = "https://pubscript.dev";
    headers["X-Title"] = "PubScript";
  }

  if (config.apiVersion && config.kind !== "anthropic") {
    headers["openai-api-version"] = config.apiVersion;
  }

  Object.assign(headers, config.headers);
  return headers;
}

/** Join a base URL and a path, avoiding double slashes. */
function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

/** POST a JSON body and return the raw Response. */
async function post(
  config: ResolvedProvider,
  path: string,
  body: Record<string, unknown>,
  opts: CallOptions,
): Promise<Response> {
  const url = joinUrl(config.baseUrl, path);
  return fetchWithRetry(url, {
    method: "POST",
    headers: buildHeaders(config),
    body: JSON.stringify(body),
    signal: opts.signal ?? null,
  });
}

// ---------------------------------------------------------------------------
// OpenAI-compatible adapter
// ---------------------------------------------------------------------------

function createOpenAICompatibleAdapter(
  config: ResolvedProvider,
): ProviderAdapter {
  const path = "/chat/completions";

  return {
    kind: "openai-compatible",
    async* stream(messages: Message[], opts: CallOptions) {
      const body = {
        model: config.model,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        stream: true,
        temperature: opts.temperature ?? config.temperature ?? 0.7,
        max_tokens: opts.maxTokens ?? config.maxTokens ?? 4096,
        ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        ...opts.extraBody,
      };

      const response = await post(config, path, body, opts);
      for await (const event of readSSEEvents(response.body!)) {
        if (event === "[DONE]") {
          yield { type: "done" };
          return;
        }
        const json = event ? JSON.parse(event) : null;
        if (!json) {
          continue;
        }
        const choice = json.choices?.[0] as
          | { delta?: { content?: string; reasoning_content?: string } }
          | undefined;
        const delta = choice?.delta ?? {};
        if (delta.reasoning_content) {
          yield { type: "reasoning", reasoning: delta.reasoning_content };
        }
        if (delta.content) {
          yield { type: "text", text: delta.content };
        }
        if (json.usage) {
          yield { type: "done", usage: normalizeUsage(json.usage) };
        }
      }
    },
    async complete(messages: Message[], opts: CallOptions) {
      const body = {
        model: config.model,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        stream: false,
        temperature: opts.temperature ?? config.temperature ?? 0.7,
        max_tokens: opts.maxTokens ?? config.maxTokens ?? 4096,
        ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        ...opts.extraBody,
      };

      const response = await post(config, path, body, opts);
      const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: Record<string, unknown>;
      };
      const text = json.choices?.[0]?.message?.content ?? "";
      return {
        text,
        usage: json.usage ? normalizeUsage(json.usage) : { promptTokens: 0, completionTokens: 0, total: 0 },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Anthropic adapter
// ---------------------------------------------------------------------------

function createAnthropicAdapter(config: ResolvedProvider): ProviderAdapter {
  const path = "/v1/messages";

  return {
    kind: "anthropic",
    async* stream(messages: Message[], opts: CallOptions) {
      const system = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n");
      const nonSystem = messages.filter((m) => m.role !== "system");

      const body = {
        model: config.model,
        max_tokens: opts.maxTokens ?? config.maxTokens ?? 4096,
        temperature: opts.temperature ?? config.temperature ?? 0.7,
        stream: true,
        anthropic_version: config.apiVersion ?? "2023-06-01",
        ...(system ? { system } : {}),
        messages: nonSystem.map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        })),
        ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        ...opts.extraBody,
      };

      const response = await post(config, path, body, opts);
      for await (const event of readSSEEvents(response.body!)) {
        if (event === "[DONE]") {
          yield { type: "done" };
          return;
        }
        const json = event ? JSON.parse(event) : null;
        if (!json) {
          continue;
        }
        if (json.type === "content_block_delta") {
          const delta = json.delta as { type?: string; text?: string; thinking?: string };
          if (delta.type === "text_delta" && delta.text) {
            yield { type: "text", text: delta.text };
          } else if (delta.type === "thinking_delta" && delta.thinking) {
            yield { type: "reasoning", reasoning: delta.thinking };
          } else if (delta.type === "input_json_delta" && delta.thinking) {
            yield { type: "reasoning", reasoning: delta.thinking };
          }
        } else if (json.type === "message_delta") {
          const usage = json.delta?.usage as { output_tokens?: number } | undefined;
          if (usage?.output_tokens) {
            yield {
              type: "done",
              usage: {
                promptTokens: json.usage?.input_tokens ?? 0,
                completionTokens: usage.output_tokens,
                total: (json.usage?.input_tokens ?? 0) + usage.output_tokens,
              },
            };
          }
        }
      }
    },
    async complete(messages: Message[], opts: CallOptions) {
      const system = messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n");
      const nonSystem = messages.filter((m) => m.role !== "system");

      const body = {
        model: config.model,
        max_tokens: opts.maxTokens ?? config.maxTokens ?? 4096,
        temperature: opts.temperature ?? config.temperature ?? 0.7,
        stream: false,
        anthropic_version: config.apiVersion ?? "2023-06-01",
        ...(system ? { system } : {}),
        messages: nonSystem.map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        })),
        ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        ...opts.extraBody,
      };

      const response = await post(config, path, body, opts);
      const json = (await response.json()) as {
        content?: Array<{ type?: string; text?: string; thinking?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = (json.content ?? [])
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("");
      const reasoning = (json.content ?? [])
        .filter((block) => block.type === "thinking")
        .map((block) => block.thinking ?? "")
        .join("");
      const usage = json.usage
        ? {
            promptTokens: json.usage.input_tokens ?? 0,
            completionTokens: json.usage.output_tokens ?? 0,
            total: (json.usage.input_tokens ?? 0) + (json.usage.output_tokens ?? 0),
          }
        : { promptTokens: 0, completionTokens: 0, total: 0 };
      return { text, ...(reasoning ? { reasoning } : {}), usage };
    },
  };
}

// ---------------------------------------------------------------------------
// Google (Gemini) adapter
// ---------------------------------------------------------------------------

/** Shape of a Gemini `streamGenerateContent` response. */
interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        thinking?: { reasoning_text?: string };
      }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function createGoogleAdapter(config: ResolvedProvider): ProviderAdapter {
  const path = "/v1beta/models/chat:streamGenerateContent";

  return {
    kind: "google",
    async* stream(messages: Message[], opts: CallOptions) {
      const body = {
        contents: messages.map((m) => ({
          role: m.role === "system" ? "user" : m.role,
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          temperature: opts.temperature ?? config.temperature ?? 0.7,
          maxOutputTokens: opts.maxTokens ?? config.maxTokens ?? 4096,
          ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        },
        ...opts.extraBody,
      };

      const response = await post(config, path, body, opts);
      for await (const event of readSSEEvents(response.body!)) {
        if (event === "[DONE]") {
          yield { type: "done" };
          return;
        }
        const json = event ? JSON.parse(event) : null;
        if (!json) {
          continue;
        }
        const candidates = json.candidates ?? [];
        for (const candidate of candidates) {
          const parts = candidate.content?.parts ?? [];
          for (const part of parts) {
            if (part.text) {
              yield { type: "text", text: part.text };
            }
            if (part.thinking?.reasoning_text) {
              yield { type: "reasoning", reasoning: part.thinking.reasoning_text };
            }
          }
        }
        if (json.usageMetadata) {
          const meta = json.usageMetadata as {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
          yield {
            type: "done",
            usage: {
              promptTokens: meta.promptTokenCount ?? 0,
              completionTokens: meta.candidatesTokenCount ?? 0,
              total: meta.totalTokenCount ?? 0,
            },
          };
        }
      }
    },
    async complete(messages: Message[], opts: CallOptions) {
      const body = {
        contents: messages.map((m) => ({
          role: m.role === "system" ? "user" : m.role,
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          temperature: opts.temperature ?? config.temperature ?? 0.7,
          maxOutputTokens: opts.maxTokens ?? config.maxTokens ?? 4096,
          ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        },
        ...opts.extraBody,
      };

      const response = await post(config, path, body, opts);
      const json = (await response.json()) as GeminiResponse;
      const text = (json.candidates ?? [])
        .flatMap((c) => c.content?.parts ?? [])
        .filter((p) => p.text)
        .map((p) => p.text)
        .join("");
      const reasoning = (json.candidates ?? [])
        .flatMap((c) => c.content?.parts ?? [])
        .filter((p) => p.thinking?.reasoning_text)
        .map((p) => p.thinking?.reasoning_text)
        .join("");
      const meta = json.usageMetadata ?? {};
      const usage = {
        promptTokens: meta.promptTokenCount ?? 0,
        completionTokens: meta.candidatesTokenCount ?? 0,
        total: meta.totalTokenCount ?? 0,
      };
      return { text, ...(reasoning ? { reasoning } : {}), usage };
    },
  };
}

// ---------------------------------------------------------------------------
// OpenRouter adapter (OpenAI-compatible with extra headers)
// ---------------------------------------------------------------------------

function createOpenRouterAdapter(config: ResolvedProvider): ProviderAdapter {
  // OpenRouter speaks the OpenAI chat-completions wire format; the only
  // differences are the extra referer/title headers, handled in buildHeaders.
  return createOpenAICompatibleAdapter({
    ...config,
    baseUrl: config.baseUrl ?? "https://openrouter.ai/api/v1",
  });
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Resolve a provider config into a concrete adapter.
 *
 * @throws {UnknownProviderError} if the kind is not recognized.
 */
export function getProvider(config: ResolvedProvider): ProviderAdapter {
  switch (config.kind) {
    case "openai-compatible":
      return createOpenAICompatibleAdapter(config);
    case "anthropic":
      return createAnthropicAdapter(config);
    case "google":
      return createGoogleAdapter(config);
    case "openrouter":
      return createOpenRouterAdapter(config);
    default:
      throw new UnknownProviderError((config as { kind: string }).kind);
  }
}

/** Re-export for parity with the auth-error surface used by adapters. */
export { ProviderAuthError };
