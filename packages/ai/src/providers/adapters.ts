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
import { fetchWithRetry, parseSSEEvent, readSSEEvents } from "../http.js";
import { normalizeThinking, splitThinkTags, ThinkTagParser } from "../thinking.js";
import {
  messageText,
  type CallOptions,
  type CompletionUsage,
  type Message,
  type MessageContent,
  type ProviderAdapter,
  type ResolvedProvider,
} from "./types.js";

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const m = /^data:([^;,]+);base64,(.+)$/i.exec(url);
  if (!m || !m[1] || !m[2]) return null;
  return { mimeType: m[1], data: m[2] };
}

function toAnthropicContent(content: MessageContent): unknown {
  if (typeof content === "string") return content;
  return content.map((part) => {
    if (part.type === "text") {
      return { type: "text", text: part.text };
    }
    const parsed = parseDataUrl(part.image_url.url);
    if (parsed) {
      return {
        type: "image",
        source: {
          type: "base64",
          media_type: parsed.mimeType,
          data: parsed.data,
        },
      };
    }
    return {
      type: "image",
      source: { type: "url", url: part.image_url.url },
    };
  });
}

function toGoogleParts(content: MessageContent): Array<Record<string, unknown>> {
  if (typeof content === "string") return [{ text: content }];
  const parts: Array<Record<string, unknown>> = [];
  for (const part of content) {
    if (part.type === "text") {
      parts.push({ text: part.text });
    } else {
      const parsed = parseDataUrl(part.image_url.url);
      if (parsed) {
        parts.push({
          inline_data: {
            mime_type: parsed.mimeType,
            data: parsed.data,
          },
        });
      }
    }
  }
  return parts.length > 0 ? parts : [{ text: "" }];
}

/** Normalize a raw provider usage + optional local timings object into our canonical shape. */
function normalizeUsage(
  usage?: Record<string, unknown>,
  timings?: Record<string, unknown>,
): CompletionUsage {
  const promptTokens =
    (usage?.prompt_tokens as number) ??
    (timings?.prompt_n as number) ??
    0;
  const completionTokens =
    (usage?.completion_tokens as number) ??
    (usage?.completion_tokens_details as number) ??
    (timings?.predicted_n as number) ??
    0;
  const total =
    (usage?.total_tokens as number) ??
    promptTokens + completionTokens;
  const predictedPerSec =
    typeof timings?.predicted_per_second === "number" && timings.predicted_per_second > 0
      ? Number(timings.predicted_per_second.toFixed(1))
      : undefined;
  const promptMs =
    typeof timings?.prompt_ms === "number" ? timings.prompt_ms : undefined;
  const completionMs =
    typeof timings?.predicted_ms === "number" ? timings.predicted_ms : undefined;
  return {
    promptTokens,
    completionTokens,
    total,
    ...(predictedPerSec !== undefined ? { tokensPerSec: predictedPerSec } : {}),
    ...(promptMs !== undefined ? { promptMs } : {}),
    ...(completionMs !== undefined ? { completionMs } : {}),
  };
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
  } else if (config.kind === "google") {
    if (config.apiKey) {
      headers["x-goog-api-key"] = config.apiKey;
      headers["authorization"] = `Bearer ${config.apiKey}`;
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

function extractReasoningFromDelta(delta: Record<string, unknown>): string {
  if (typeof delta.reasoning_content === "string" && delta.reasoning_content) {
    return delta.reasoning_content;
  }
  if (typeof delta.reasoning === "string" && delta.reasoning) {
    return delta.reasoning;
  }
  if (typeof delta.thought === "string" && delta.thought) {
    return delta.thought;
  }
  if (Array.isArray(delta.reasoning_details)) {
    return delta.reasoning_details
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          if (typeof obj.text === "string") return obj.text;
          if (typeof obj.content === "string") return obj.content;
        }
        return "";
      })
      .join("");
  }
  return "";
}

// ---------------------------------------------------------------------------
// OpenAI-compatible adapter
// ---------------------------------------------------------------------------

function createOpenAICompatibleAdapter(
  config: ResolvedProvider,
): ProviderAdapter {
  const path = config.baseUrl.replace(/\/+$/, "").endsWith("/chat/completions")
    ? ""
    : "/chat/completions";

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
      const thinkParser = new ThinkTagParser();
      let sawDone = false;

      for await (const event of readSSEEvents(response.body!)) {
        if (event === "[DONE]") {
          for (const seg of thinkParser.flush()) {
            if (seg.value) {
              yield seg.kind === "reasoning"
                ? { type: "reasoning", reasoning: seg.value }
                : { type: "text", text: seg.value };
            }
          }
          if (!sawDone) {
            yield { type: "done" };
          }
          return;
        }
        const json = parseSSEEvent<{
          choices?: Array<{ delta?: Record<string, unknown> }>;
          usage?: Record<string, unknown>;
          timings?: Record<string, unknown>;
        }>(event);
        if (!json) {
          continue;
        }
        const choice = json.choices?.[0];
        const delta = (choice?.delta ?? {}) as Record<string, unknown>;
        const deltaReasoning = extractReasoningFromDelta(delta);
        if (deltaReasoning) {
          yield { type: "reasoning", reasoning: deltaReasoning };
        }
        if (typeof delta.content === "string" && delta.content) {
          for (const seg of thinkParser.push(delta.content)) {
            if (!seg.value) continue;
            yield seg.kind === "reasoning"
              ? { type: "reasoning", reasoning: seg.value }
              : { type: "text", text: seg.value };
          }
        }
        if (json.usage || json.timings) {
          for (const seg of thinkParser.flush()) {
            if (!seg.value) continue;
            yield seg.kind === "reasoning"
              ? { type: "reasoning", reasoning: seg.value }
              : { type: "text", text: seg.value };
          }
          sawDone = true;
          yield { type: "done", usage: normalizeUsage(json.usage, json.timings) };
        }
      }

      for (const seg of thinkParser.flush()) {
        if (!seg.value) continue;
        yield seg.kind === "reasoning"
          ? { type: "reasoning", reasoning: seg.value }
          : { type: "text", text: seg.value };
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
        choices?: Array<{ message?: Record<string, unknown> }>;
        usage?: Record<string, unknown>;
      };
      const message = json.choices?.[0]?.message ?? {};
      const rawContent = typeof message.content === "string" ? message.content : "";
      const explicitReasoning = extractReasoningFromDelta(message);
      const split = splitThinkTags(rawContent);
      const reasoning = [explicitReasoning, split.reasoning].filter(Boolean).join("");
      const text = split.text;
      return {
        text,
        ...(reasoning ? { reasoning } : {}),
        usage: json.usage ? normalizeUsage(json.usage) : { promptTokens: 0, completionTokens: 0, total: 0 },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Anthropic adapter
// ---------------------------------------------------------------------------

function createAnthropicAdapter(config: ResolvedProvider): ProviderAdapter {
  const path = config.baseUrl.replace(/\/+$/, "").endsWith("/v1")
    ? "/messages"
    : "/v1/messages";

  return {
    kind: "anthropic",
    async* stream(messages: Message[], opts: CallOptions) {
      const system = messages
        .filter((m) => m.role === "system")
        .map((m) => messageText(m.content))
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
          content: toAnthropicContent(m.content),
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
        .map((m) => messageText(m.content))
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
          content: toAnthropicContent(m.content),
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
        thought?: boolean;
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
  const trimmedBase = config.baseUrl.replace(/\/+$/, "");
  const streamPath = trimmedBase.endsWith("/v1beta")
    ? `/models/${encodeURIComponent(config.model)}:streamGenerateContent?alt=sse`
    : "/v1beta/models/chat:streamGenerateContent";
  const completePath = trimmedBase.endsWith("/v1beta")
    ? `/models/${encodeURIComponent(config.model)}:generateContent`
    : "/v1beta/models/chat:streamGenerateContent";

  return {
    kind: "google",
    async* stream(messages: Message[], opts: CallOptions) {
      const body = {
        contents: messages.map((m) => ({
          role: m.role === "system" ? "user" : m.role,
          parts: toGoogleParts(m.content),
        })),
        generationConfig: {
          temperature: opts.temperature ?? config.temperature ?? 0.7,
          maxOutputTokens: opts.maxTokens ?? config.maxTokens ?? 4096,
          ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        },
        ...opts.extraBody,
      };

      const response = await post(config, streamPath, body, opts);
      for await (const event of readSSEEvents(response.body!)) {
        if (event === "[DONE]") {
          yield { type: "done" };
          return;
        }
        const json = parseSSEEvent<GeminiResponse>(event);
        if (!json) {
          continue;
        }
        const candidates = json.candidates ?? [];
        for (const candidate of candidates) {
          const parts = candidate.content?.parts ?? [];
          for (const part of parts) {
            if (part.thought && part.text) {
              yield { type: "reasoning", reasoning: part.text };
            } else if (part.text) {
              yield { type: "text", text: part.text };
            }
            if (part.thinking?.reasoning_text) {
              yield { type: "reasoning", reasoning: part.thinking.reasoning_text };
            }
          }
        }
        if (json.usageMetadata) {
          const meta = json.usageMetadata;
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
          parts: toGoogleParts(m.content),
        })),
        generationConfig: {
          temperature: opts.temperature ?? config.temperature ?? 0.7,
          maxOutputTokens: opts.maxTokens ?? config.maxTokens ?? 4096,
          ...normalizeThinking(config.kind, opts.thinking ?? config.thinking),
        },
        ...opts.extraBody,
      };

      const response = await post(config, completePath, body, opts);
      const json = (await response.json()) as GeminiResponse;
      const parts = (json.candidates ?? []).flatMap((c) => c.content?.parts ?? []);
      const text = parts
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text)
        .join("");
      const reasoning = parts
        .map((p) => (p.thought && p.text ? p.text : p.thinking?.reasoning_text ?? ""))
        .filter(Boolean)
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
