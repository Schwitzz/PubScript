import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AgentController, isRateLimitError } from "./index.js";
import type { CompletionUsage, ResolvedProvider } from "./index.js";

/** Build a `text/event-stream` Response from a list of SSE event payloads. */
function sseResponse(events: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`data: ${event}\n\n`));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, {
    status,
    headers: { "content-type": "text/event-stream" },
  });
}

/** Build a JSON Response (for non-streaming completions). */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const config: ResolvedProvider = {
  id: "test-openai",
  kind: "openai-compatible",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "sk-test",
  model: "gpt-4o",
  contextWindow: 128_000,
};

let savedFetch: typeof fetch;

beforeEach(() => {
  savedFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = savedFetch;
  vi.restoreAllMocks();
});

describe("AgentController.stream", () => {
  it("yields text deltas in order", async () => {
    globalThis.fetch = (() =>
      sseResponse([
        JSON.stringify({ choices: [{ delta: { content: "Hello" } }] }),
        JSON.stringify({ choices: [{ delta: { content: " world" } }] }),
      ])) as unknown as typeof fetch;

    const agent = new AgentController(config);
    const text: string[] = [];
    for await (const chunk of agent.stream([{ role: "user", content: "hi" }], {}, { onText: (t) => text.push(t) })) {
      if (chunk.type === "text" && chunk.text) {
        text.push(chunk.text);
      }
    }
    expect(text).toEqual(["Hello", " world", "Hello", " world"]);
  });

  it("tracks usage via onUsage and getUsage", async () => {
    globalThis.fetch = (() =>
      sseResponse([
        JSON.stringify({ choices: [{ delta: { content: "ok" } }] }),
        JSON.stringify({
          choices: [{ delta: {} }],
          usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
        }),
      ])) as unknown as typeof fetch;

    const agent = new AgentController(config);
    let seen: CompletionUsage | null = null;
    for await (const chunk of agent.stream([{ role: "user", content: "hi" }])) {
      if (chunk.type === "done" && chunk.usage) {
        seen = chunk.usage;
      }
    }
    expect(seen).toEqual({ promptTokens: 12, completionTokens: 3, total: 15 });
    expect(agent.getUsage()).toEqual({ promptTokens: 12, completionTokens: 3, total: 15 });
  });

  it("surfaces status transitions", async () => {
    globalThis.fetch = (() =>
      sseResponse([JSON.stringify({ choices: [{ delta: { content: "ok" } }] })])) as unknown as typeof fetch;

    const agent = new AgentController(config);
    const statuses: string[] = [];
    for await (const _ of agent.stream([{ role: "user", content: "hi" }], {}, { onStatus: (s) => statuses.push(s) })) {
      void _;
    }
    expect(statuses).toContain("streaming");
    expect(statuses).toContain("done");
  });
});

describe("AgentController.collect", () => {
  it("assembles text, reasoning, and usage and reports status", async () => {
    globalThis.fetch = (() =>
      sseResponse([
        JSON.stringify({ choices: [{ delta: { reasoning_content: "hmm" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "Final" } }] }),
        JSON.stringify({ choices: [{ delta: { content: " answer" } }] }),
        JSON.stringify({
          choices: [{ delta: {} }],
          usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
        }),
      ])) as unknown as typeof fetch;

    const agent = new AgentController(config);
    const statuses: string[] = [];
    const { result } = await agent.collect(
      [{ role: "user", content: "q" }],
      {},
      { onStatus: (s) => statuses.push(s) },
    );
    expect(result.text).toBe("Final answer");
    expect(result.reasoning).toBe("hmm");
    expect(result.usage).toEqual({ promptTokens: 5, completionTokens: 2, total: 7 });
    expect(statuses).toEqual(expect.arrayContaining(["thinking", "streaming", "done"]));
  });
});

describe("thinking-param mapping", () => {
  it("maps thinking config onto the request body", async () => {
    const calls: Array<RequestInit> = [];
    globalThis.fetch = ((_url: string, init: RequestInit) => {
      calls.push(init);
      return Promise.resolve(
        sseResponse([JSON.stringify({ choices: [{ delta: { content: "ok" } }] })]),
      );
    }) as unknown as typeof fetch;

    const agent = new AgentController(config);
    await agent.collectStream(
      [{ role: "user", content: "q" }],
      { thinking: { enabled: true, effort: "high" } },
    );

    const init = calls[0] as RequestInit;
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toHaveProperty("reasoning_effort", "high");
  });
});

describe("429 retry", () => {
  it("retries a rate-limited request and succeeds", async () => {
    let calls = 0;
    globalThis.fetch = ((() => {
      calls += 1;
      if (calls === 1) {
        return jsonResponse({ error: { message: "rate limited" } }, 429);
      }
      return sseResponse([JSON.stringify({ choices: [{ delta: { content: "recovered" } }] })]);
    })) as unknown as typeof fetch;

    const agent = new AgentController(config, 3, 1);
    const { result } = await agent.collect([{ role: "user", content: "hi" }], {}, {});
    expect(result.text).toBe("recovered");
    expect(calls).toBe(2);
  });

  it("gives up after maxRetries and throws", async () => {
    globalThis.fetch = (() =>
      jsonResponse({ error: { message: "rate limited" } }, 429)) as unknown as typeof fetch;

    const agent = new AgentController(config, 2, 1);
    await expect(agent.collectStream([{ role: "user", content: "hi" }])).rejects.toThrow();
    // 1 initial + 2 retries
    expect(agent.getAttempts()).toBe(3);
  });
});

describe("budget enforcement", () => {
  it("throws BudgetExceededError before any network call", async () => {
    const tinyConfig: ResolvedProvider = { ...config, contextWindow: 8 };
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const agent = new AgentController(tinyConfig);
    await expect(
      agent.collectStream([{ role: "system", content: "x".repeat(200) }]),
    ).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("isRateLimitError", () => {
  it("detects 429 errors", () => {
    expect(isRateLimitError({ status: 429 })).toBe(true);
    expect(isRateLimitError(new Error("429 Too Many Requests"))).toBe(true);
    expect(isRateLimitError(new Error("boom"))).toBe(false);
    expect(isRateLimitError(null)).toBe(false);
  });
});
