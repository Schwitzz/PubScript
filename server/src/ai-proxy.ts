import type { FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import { bearerToken, requireAuth, userFromToken } from "./auth.js";

export type AIProxyContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type AIProxyMessageContent = string | AIProxyContentPart[];

export interface AIProxyMessage {
  role: string;
  content: AIProxyMessageContent;
}

function proxyMessageText(content: AIProxyMessageContent): string {
  if (typeof content === "string") return content;
  return content
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

function parseProxyDataUrl(url: string): { mimeType: string; data: string } | null {
  const m = /^data:([^;,]+);base64,(.+)$/i.exec(url);
  if (!m || !m[1] || !m[2]) return null;
  return { mimeType: m[1], data: m[2] };
}

function toAnthropicProxyContent(content: AIProxyMessageContent): unknown {
  if (typeof content === "string") return content;
  return content.map((part) => {
    if (part.type === "text") return { type: "text", text: part.text };
    const parsed = parseProxyDataUrl(part.image_url.url);
    if (parsed) {
      return {
        type: "image",
        source: { type: "base64", media_type: parsed.mimeType, data: parsed.data },
      };
    }
    return { type: "image", source: { type: "url", url: part.image_url.url } };
  });
}

function toGoogleProxyParts(content: AIProxyMessageContent): Array<Record<string, unknown>> {
  if (typeof content === "string") return [{ text: content }];
  const parts: Array<Record<string, unknown>> = [];
  for (const part of content) {
    if (part.type === "text") {
      parts.push({ text: part.text });
    } else {
      const parsed = parseProxyDataUrl(part.image_url.url);
      if (parsed) {
        parts.push({ inline_data: { mime_type: parsed.mimeType, data: parsed.data } });
      }
    }
  }
  return parts.length > 0 ? parts : [{ text: "" }];
}

export interface AIProxyThinking {
  enabled?: boolean | undefined;
  effort?: "low" | "medium" | "high" | undefined;
  budget?: number | undefined;
}

export interface AIProxyChatBody {
  kind?: string | undefined;
  baseUrl?: string | undefined;
  apiKey?: string | undefined;
  model?: string | undefined;
  messages?: AIProxyMessage[] | undefined;
  temperature?: number | undefined;
  maxTokens?: number | undefined;
  stream?: boolean | undefined;
  thinking?: AIProxyThinking | undefined;
}

interface ThinkSegment {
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

function findNextTag(text: string, tags: string[]): { index: number; length: number } | null {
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

class ProxyThinkTagParser {
  private inThink = false;
  private pending = "";

  push(chunk: string): ThinkSegment[] {
    if (!chunk) return [];
    if (!this.inThink && !this.pending && !chunk.includes("<")) {
      return [{ kind: "text", value: chunk }];
    }
    const out: ThinkSegment[] = [];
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

  flush(): ThinkSegment[] {
    if (!this.pending) return [];
    const value = this.pending;
    this.pending = "";
    return [{ kind: this.inThink ? "reasoning" : "text", value }];
  }
}

function splitThinkTags(raw: string): { text: string; reasoning: string } {
  const parser = new ProxyThinkTagParser();
  const segs = [...parser.push(raw), ...parser.flush()];
  let text = "";
  let reasoning = "";
  for (const s of segs) {
    if (s.kind === "reasoning") reasoning += s.value;
    else text += s.value;
  }
  return { text, reasoning };
}

function extractReasoningFromRecord(obj: Record<string, unknown> | undefined): string {
  if (!obj) return "";
  if (typeof obj.reasoning_content === "string" && obj.reasoning_content) {
    return obj.reasoning_content;
  }
  if (typeof obj.reasoning === "string" && obj.reasoning) {
    return obj.reasoning;
  }
  if (typeof obj.thought === "string" && obj.thought) {
    return obj.thought;
  }
  if (Array.isArray(obj.reasoning_details)) {
    return obj.reasoning_details
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          if (typeof rec.text === "string") return rec.text;
          if (typeof rec.content === "string") return rec.content;
        }
        return "";
      })
      .join("");
  }
  return "";
}

async function* readUpstreamSSE(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const dataLines: string[] = [];

  const flush = (): string | null => {
    if (dataLines.length === 0) return null;
    const val = dataLines.join("\n");
    dataLines.length = 0;
    return val;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: true });
    }
    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      let line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line === "") {
        const payload = flush();
        if (payload !== null) yield payload;
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).replace(/^ /, ""));
      }
    }
    if (done) break;
  }
  if (buffer.length > 0) {
    if (buffer.startsWith("data:")) {
      dataLines.push(buffer.slice(5).replace(/^ /, ""));
    }
    const payload = flush();
    if (payload !== null) yield payload;
  }
}

function buildUpstreamSpec(body: AIProxyChatBody, stream: boolean): {
  url: string;
  headers: Record<string, string>;
  payload: Record<string, unknown>;
  kind: string;
} {
  const kind = body.kind || "openai-compatible";
  const baseUrl = (body.baseUrl ?? "http://localhost:11434/v1").replace(/\/+$/, "");
  const model = body.model || "llama3.2";
  const messages = body.messages ?? [];
  const temperature = body.temperature ?? 0.7;
  const maxTokens = body.maxTokens ?? 2048;
  const thinking = body.thinking;

  if (kind === "anthropic") {
    const systemMsg = messages
      .filter((m) => m.role === "system")
      .map((m) => proxyMessageText(m.content))
      .join("\n\n");
    const chatMsgs = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: toAnthropicProxyContent(m.content),
      }));
    const url = baseUrl.endsWith("/messages")
      ? baseUrl
      : baseUrl.endsWith("/v1")
        ? `${baseUrl}/messages`
        : `${baseUrl}/v1/messages`;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
    };
    if (body.apiKey) headers["x-api-key"] = body.apiKey;
    const budget = Math.min(thinking?.budget ?? 2048, 32768);
    return {
      kind,
      url,
      headers,
      payload: {
        model,
        max_tokens: maxTokens,
        temperature,
        stream,
        ...(systemMsg ? { system: systemMsg } : {}),
        messages: chatMsgs,
        ...(thinking?.enabled
          ? { thinking: { type: "enabled", budget_tokens: budget } }
          : {}),
      },
    };
  }

  if (kind === "google") {
    const action = stream ? "streamGenerateContent?alt=sse" : "generateContent";
    const url = baseUrl.includes(":streamGenerateContent") || baseUrl.includes(":generateContent")
      ? baseUrl
      : baseUrl.endsWith("/v1beta")
        ? `${baseUrl}/models/${encodeURIComponent(model)}:${action}`
        : `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:${action}`;
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (body.apiKey) {
      headers["x-goog-api-key"] = body.apiKey;
      headers.authorization = `Bearer ${body.apiKey}`;
    }
    const budget = thinking?.budget ?? 2048;
    return {
      kind,
      url,
      headers,
      payload: {
        contents: messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: toGoogleProxyParts(m.content),
        })),
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
          ...(thinking?.enabled
            ? {
                thinkingConfig: {
                  thinkingBudget: budget,
                  includeThoughts: true,
                },
              }
            : {}),
        },
      },
    };
  }

  const url = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (body.apiKey) {
    headers.authorization = `Bearer ${body.apiKey}`;
  }
  if (kind === "openrouter") {
    headers["HTTP-Referer"] = "https://pubscript.dev";
    headers["X-Title"] = "PubScript";
  }

  return {
    kind,
    url,
    headers,
    payload: {
      model,
      messages,
      stream,
      temperature,
      max_tokens: maxTokens,
      ...(thinking?.enabled
        ? { reasoning_effort: thinking.effort ?? "medium" }
        : {}),
    },
  };
}

export interface AIProxyUsage {
  promptTokens: number;
  completionTokens: number;
  total: number;
  tokensPerSec?: number;
  promptMs?: number;
  completionMs?: number;
}

export type AIStreamEvent =
  | { type: "status"; status: "connecting" | "thinking" | "streaming" }
  | { type: "reasoning"; reasoning: string }
  | { type: "text"; text: string }
  | { type: "done"; usage?: AIProxyUsage }
  | { type: "error"; error: string };

/**
 * Runs a streaming completion against the upstream provider and pushes
 * normalized events through `emit`. Shared by the SSE proxy route and the
 * WebSocket proxy route so both transports produce identical event streams.
 *
 * Upstream HTTP errors are emitted as `{ type: "error" }` events (the SSE
 * route flushes its 200 headers before contacting the provider so reverse
 * proxies never buffer or time out while a model loads). Network failures
 * throw and are handled by the caller.
 */
export async function streamUpstreamAI(
  body: AIProxyChatBody,
  signal: AbortSignal,
  emit: (ev: AIStreamEvent) => void,
): Promise<void> {
  const spec = buildUpstreamSpec(body, true);
  emit({ type: "status", status: "connecting" });

  const upstreamRes = await fetch(spec.url, {
    method: "POST",
    headers: spec.headers,
    body: JSON.stringify(spec.payload),
    signal,
  });

  if (!upstreamRes.ok) {
    const errText = await upstreamRes.text().catch(() => "");
    emit({
      type: "error",
      error: `Provider HTTP ${upstreamRes.status}: ${errText}`,
    });
    return;
  }

  const contentType = upstreamRes.headers.get("content-type") ?? "";
  const thinkParser = new ProxyThinkTagParser();
  let finalUsage: AIProxyUsage | undefined;
  let currentPhase: "connecting" | "thinking" | "streaming" = "connecting";

  const setPhase = (phase: "thinking" | "streaming") => {
    if (currentPhase !== phase) {
      currentPhase = phase;
      emit({ type: "status", status: phase });
    }
  };
  const emitReasoning = (text: string) => {
    if (!text) return;
    setPhase("thinking");
    emit({ type: "reasoning", reasoning: text });
  };
  const emitSegments = (segments: ThinkSegment[]) => {
    for (const seg of segments) {
      if (!seg.value) continue;
      if (seg.kind === "reasoning") {
        emitReasoning(seg.value);
      } else {
        setPhase("streaming");
        emit({ type: "text", text: seg.value });
      }
    }
  };

  if (contentType.includes("application/json") || !upstreamRes.body) {
    const json = (await upstreamRes.json()) as Record<string, unknown>;
    if (spec.kind === "anthropic") {
      const content = Array.isArray(json.content)
        ? (json.content as Array<{ type?: string; text?: string; thinking?: string }>)
        : [];
      const reasoning = content
        .filter((c) => c.type === "thinking")
        .map((c) => c.thinking ?? "")
        .join("");
      const text = content
        .filter((c) => c.type === "text" || (!c.type && c.text))
        .map((c) => c.text ?? "")
        .join("");
      if (reasoning) emitSegments([{ kind: "reasoning", value: reasoning }]);
      if (text) emitSegments(thinkParser.push(text));
    } else if (spec.kind === "google") {
      const candidates = Array.isArray(json.candidates)
        ? (json.candidates as Array<{
            content?: {
              parts?: Array<{
                text?: string;
                thought?: boolean;
                thinking?: { reasoning_text?: string };
              }>;
            };
          }>)
        : [];
      for (const cand of candidates) {
        for (const part of cand.content?.parts ?? []) {
          if (part.thought && part.text) {
            emitSegments([{ kind: "reasoning", value: part.text }]);
          } else if (part.text) {
            emitSegments(thinkParser.push(part.text));
          }
          if (part.thinking?.reasoning_text) {
            emitSegments([{ kind: "reasoning", value: part.thinking.reasoning_text }]);
          }
        }
      }
    } else {
      const choices = Array.isArray(json.choices)
        ? (json.choices as Array<{ message?: Record<string, unknown> }>)
        : [];
      const msg = choices[0]?.message;
      const explicitReasoning = extractReasoningFromRecord(msg);
      const rawText = typeof msg?.content === "string" ? msg.content : "";
      if (explicitReasoning) emitSegments([{ kind: "reasoning", value: explicitReasoning }]);
      if (rawText) emitSegments(thinkParser.push(rawText));
    }
    emitSegments(thinkParser.flush());
    emit({ type: "done", ...(finalUsage ? { usage: finalUsage } : {}) });
    return;
  }

  for await (const rawEvent of readUpstreamSSE(upstreamRes.body)) {
    if (signal.aborted) break;
    if (rawEvent === "[DONE]") {
      break;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawEvent) as Record<string, unknown>;
    } catch {
      continue;
    }

    if (spec.kind === "anthropic") {
      if (parsed.type === "content_block_delta") {
        const delta = (parsed.delta ?? {}) as {
          type?: string;
          text?: string;
          thinking?: string;
        };
        if (delta.type === "thinking_delta" && delta.thinking) {
          emitReasoning(delta.thinking);
        } else if (delta.type === "text_delta" && delta.text) {
          emitSegments(thinkParser.push(delta.text));
        }
      } else if (parsed.type === "message_delta") {
        const delta = (parsed.delta ?? {}) as { usage?: { output_tokens?: number } };
        const usage = (parsed.usage ?? {}) as { input_tokens?: number };
        if (delta.usage?.output_tokens !== undefined) {
          const promptTokens = usage.input_tokens ?? 0;
          const completionTokens = delta.usage.output_tokens;
          finalUsage = {
            promptTokens,
            completionTokens,
            total: promptTokens + completionTokens,
          };
        }
      }
      continue;
    }

    if (spec.kind === "google") {
      const candidates = Array.isArray(parsed.candidates)
        ? (parsed.candidates as Array<{
            content?: {
              parts?: Array<{
                text?: string;
                thought?: boolean;
                thinking?: { reasoning_text?: string };
              }>;
            };
          }>)
        : [];
      for (const cand of candidates) {
        for (const part of cand.content?.parts ?? []) {
          if (part.thought && part.text) {
            emitReasoning(part.text);
          } else if (part.text) {
            emitSegments(thinkParser.push(part.text));
          }
          if (part.thinking?.reasoning_text) {
            emitReasoning(part.thinking.reasoning_text);
          }
        }
      }
      const meta = parsed.usageMetadata as
        | {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          }
        | undefined;
      if (meta) {
        finalUsage = {
          promptTokens: meta.promptTokenCount ?? 0,
          completionTokens: meta.candidatesTokenCount ?? 0,
          total: meta.totalTokenCount ?? 0,
        };
      }
      continue;
    }

    // OpenAI-compatible / Ollama / llama.cpp / LM Studio / OpenRouter
    const choices = Array.isArray(parsed.choices)
      ? (parsed.choices as Array<{ delta?: Record<string, unknown>; message?: Record<string, unknown> }>)
      : [];
    const delta = choices[0]?.delta ?? choices[0]?.message;
    const deltaReasoning = extractReasoningFromRecord(delta);
    if (deltaReasoning) {
      emitReasoning(deltaReasoning);
    }
    if (typeof delta?.content === "string" && delta.content) {
      emitSegments(thinkParser.push(delta.content));
    }
    const usage = parsed.usage as
      | { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
      | undefined;
    const timings = parsed.timings as
      | {
          prompt_n?: number;
          predicted_n?: number;
          prompt_ms?: number;
          predicted_ms?: number;
          predicted_per_second?: number;
        }
      | undefined;
    if (usage || timings) {
      const promptTokens = usage?.prompt_tokens ?? timings?.prompt_n ?? 0;
      const completionTokens = usage?.completion_tokens ?? timings?.predicted_n ?? 0;
      finalUsage = {
        promptTokens,
        completionTokens,
        total: usage?.total_tokens ?? promptTokens + completionTokens,
        ...(typeof timings?.predicted_per_second === "number" &&
        timings.predicted_per_second > 0
          ? { tokensPerSec: Number(timings.predicted_per_second.toFixed(1)) }
          : {}),
        ...(typeof timings?.prompt_ms === "number"
          ? { promptMs: timings.prompt_ms }
          : {}),
        ...(typeof timings?.predicted_ms === "number"
          ? { completionMs: timings.predicted_ms }
          : {}),
      };
    }
  }

  emitSegments(thinkParser.flush());
  emit({ type: "done", ...(finalUsage ? { usage: finalUsage } : {}) });
}

export function registerAIProxyRoutes(app: FastifyInstance): void {
  const handleStreamProxy = async (req: any, reply: any) => {
    requireAuth(req);
    const body = (req.body ?? {}) as AIProxyChatBody;

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!reply.raw.writableEnded) {
        abortController.abort();
      }
    };
    reply.raw.on("close", onClientClose);

    // Hijack and flush SSE headers BEFORE contacting the upstream provider so
    // reverse proxies (e.g. Nginx Proxy Manager) never buffer or time out while
    // a model loads / prefills. Upstream HTTP errors are delivered as SSE
    // `error` events instead of HTTP status codes.
    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Content-Encoding": "identity",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    reply.raw.socket?.setNoDelay?.(true);
    reply.raw.flushHeaders?.();

    // Pad past Nginx's default 4 KB proxy_buffer_size so intermediate proxies
    // flush the stream immediately. SSE comment lines (`:` prefix) are ignored.
    reply.raw.write(`:${" ".repeat(4096)}\n\n`);

    let keepalive: ReturnType<typeof setInterval> | undefined;
    try {
      keepalive = setInterval(() => {
        if (reply.raw.writableEnded || reply.raw.destroyed) return;
        reply.raw.write(": keepalive\n\n");
      }, 15_000);

      await streamUpstreamAI(body, abortController.signal, (ev) => {
        if (reply.raw.writableEnded || reply.raw.destroyed) return;
        reply.raw.write(`data: ${JSON.stringify(ev)}\n\n`);
      });
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.raw.write("data: [DONE]\n\n");
        reply.raw.end();
      }
    } catch (err) {
      if (abortController.signal.aborted) {
        if (!reply.raw.writableEnded) {
          reply.raw.end();
        }
        return;
      }
      const message =
        err instanceof Error ? err.message : "Failed to reach AI provider from host";
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.raw.write(`data: ${JSON.stringify({ type: "error", error: message })}\n\n`);
        reply.raw.write("data: [DONE]\n\n");
        reply.raw.end();
      }
    } finally {
      if (keepalive) clearInterval(keepalive);
      reply.raw.off("close", onClientClose);
    }
  };

  app.post("/api/ai/chat/stream", handleStreamProxy);

  app.post("/api/ai/chat", async (req, reply) => {
    const body = (req.body ?? {}) as AIProxyChatBody;
    if (body.stream === true) {
      return handleStreamProxy(req, reply);
    }

    requireAuth(req);
    const spec = buildUpstreamSpec(body, false);

    try {
      const res = await fetch(spec.url, {
        method: "POST",
        headers: spec.headers,
        body: JSON.stringify(spec.payload),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return reply.code(res.status).send({ error: `Provider HTTP ${res.status}: ${errText}` });
      }
      const json = (await res.json()) as Record<string, unknown>;
      if (spec.kind === "anthropic") {
        const content = Array.isArray(json.content)
          ? (json.content as Array<{ type?: string; text?: string; thinking?: string }>)
          : [];
        const text = content
          .filter((c) => c.type === "text" || (!c.type && c.text))
          .map((c) => c.text ?? "")
          .join("");
        const reasoning = content
          .filter((c) => c.type === "thinking")
          .map((c) => c.thinking ?? "")
          .join("");
        return { ok: true, text, ...(reasoning ? { reasoning } : {}) };
      }

      if (spec.kind === "google") {
        const candidates = Array.isArray(json.candidates)
          ? (json.candidates as Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  thought?: boolean;
                  thinking?: { reasoning_text?: string };
                }>;
              };
            }>)
          : [];
        const parts = candidates.flatMap((c) => c.content?.parts ?? []);
        const text = parts
          .filter((p) => p.text && !p.thought)
          .map((p) => p.text ?? "")
          .join("");
        const reasoning = parts
          .map((p) => (p.thought && p.text ? p.text : p.thinking?.reasoning_text ?? ""))
          .filter(Boolean)
          .join("");
        return { ok: true, text, ...(reasoning ? { reasoning } : {}) };
      }

      const choices = Array.isArray(json.choices)
        ? (json.choices as Array<{ message?: Record<string, unknown> }>)
        : [];
      const msg = choices[0]?.message;
      const rawText = typeof msg?.content === "string" ? msg.content : "";
      const explicitReasoning = extractReasoningFromRecord(msg);
      const split = splitThinkTags(rawText);
      const reasoning = [explicitReasoning, split.reasoning].filter(Boolean).join("");
      return { ok: true, text: split.text, ...(reasoning ? { reasoning } : {}) };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : "Failed to reach AI provider from host",
      });
    }
  });

  app.post("/api/ai/models", async (req, reply) => {
    requireAuth(req);
    const body = (req.body ?? {}) as { baseUrl?: string; apiKey?: string };
    const baseUrl = (body.baseUrl ?? "http://localhost:11434/v1").replace(/\/+$/, "");
    const headers: Record<string, string> = {};
    if (body.apiKey) {
      headers.authorization = `Bearer ${body.apiKey}`;
    }

    const found = new Set<string>();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const modelsUrl = baseUrl.endsWith("/models") ? baseUrl : `${baseUrl}/models`;
      const res = await fetch(modelsUrl, { headers, signal: controller.signal }).catch(() => null);
      if (res?.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        for (const item of json.data ?? []) {
          if (typeof item.id === "string" && item.id.trim()) {
            found.add(item.id.trim());
          }
        }
      }
      // Also probe Ollama's native /api/tags if /v1/models returned nothing
      if (found.size === 0 && baseUrl.includes(":11434")) {
        const ollamaRoot = baseUrl.replace(/\/v1$/, "");
        const tagsRes = await fetch(`${ollamaRoot}/api/tags`, {
          headers,
          signal: controller.signal,
        }).catch(() => null);
        if (tagsRes?.ok) {
          const tagsJson = (await tagsRes.json()) as { models?: Array<{ name?: string }> };
          for (const item of tagsJson.models ?? []) {
            if (typeof item.name === "string" && item.name.trim()) {
              found.add(item.name.trim());
            }
          }
        }
      }
      return { ok: true, models: [...found] };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : "Failed to query models",
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // WebSocket AI streaming transport. Reverse proxies (e.g. Nginx Proxy
  // Manager) pass WebSocket frames through untouched, so this endpoint streams
  // tokens reliably even when SSE would be buffered. Auth is resolved from the
  // upgrade request (cookie / bearer / ?token=) or, failing that, from the
  // token carried on the first `start` frame (keeps tokens out of access logs).
  app.get("/api/ai/ws", { websocket: true }, (socket: WebSocket, req) => {
    const query = (req.query ?? {}) as { token?: string };
    const cookieToken =
      (req.cookies?.ps_session as string | undefined) ??
      (req.headers.cookie ?? "")
        .split(";")
        .map((c) => c.trim())
        .find((c) => c.startsWith("ps_session="))
        ?.slice("ps_session=".length) ??
      null;
    const initialToken = query.token ?? bearerToken(req) ?? cookieToken;
    let user = initialToken ? userFromToken(app.db, initialToken) : null;

    let abortController: AbortController | null = null;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;

    const closeSocket = (code: number, reason?: string) => {
      try {
        socket.close(code, reason);
      } catch {
        /* ignore */
      }
    };
    const stopTimers = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = undefined;
      }
      if (graceTimer) {
        clearTimeout(graceTimer);
        graceTimer = undefined;
      }
    };

    const startStream = (body: AIProxyChatBody) => {
      abortController?.abort();
      abortController = new AbortController();
      const signal = abortController.signal;

      if (!pingTimer) {
        pingTimer = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            try {
              socket.ping();
            } catch {
              /* ignore */
            }
          }
        }, 20_000);
      }

      void (async () => {
        try {
          await streamUpstreamAI(body, signal, (ev) => {
            if (signal.aborted || socket.readyState !== WebSocket.OPEN) return;
            try {
              socket.send(JSON.stringify(ev));
            } catch {
              /* ignore */
            }
          });
        } catch (err) {
          if (!signal.aborted && socket.readyState === WebSocket.OPEN) {
            try {
              socket.send(
                JSON.stringify({
                  type: "error",
                  error: err instanceof Error ? err.message : "WS AI proxy failed",
                }),
              );
            } catch {
              /* ignore */
            }
          }
        } finally {
          if (!signal.aborted && socket.readyState === WebSocket.OPEN) {
            closeSocket(1000);
          }
        }
      })();
    };

    socket.on("message", (data: WebSocket.RawData) => {
      let msg: { type?: string; token?: string; payload?: AIProxyChatBody };
      try {
        msg = JSON.parse(String(data)) as typeof msg;
      } catch {
        return;
      }

      if (msg?.type === "abort") {
        abortController?.abort();
        return;
      }

      if (msg?.type === "start") {
        // Authenticate via the start frame if the upgrade itself was
        // unauthenticated (browser WebSocket cannot set Authorization headers).
        if (!user && msg.token) {
          user = userFromToken(app.db, msg.token);
        }
        if (!user) {
          closeSocket(4401, "unauthorized");
          return;
        }
        if (graceTimer) {
          clearTimeout(graceTimer);
          graceTimer = undefined;
        }
        if (!msg.payload) {
          closeSocket(4008, "missing payload");
          return;
        }
        startStream(msg.payload);
      }
    });

    // If the upgrade was unauthenticated and no start frame arrives, close soon.
    if (!user) {
      graceTimer = setTimeout(() => closeSocket(4401, "unauthorized"), 15_000);
    }

    const cleanup = () => {
      abortController?.abort();
      stopTimers();
    };
    socket.on("close", cleanup);
    socket.on("error", cleanup);
  });
}
