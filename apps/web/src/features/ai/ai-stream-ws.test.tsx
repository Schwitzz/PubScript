/**
 * @vitest-environment jsdom
 *
 * Covers the host-proxy streaming transports added for reverse-proxied access:
 * the WebSocket path (`/api/ai/ws`) and the automatic WebSocket→SSE fallback.
 * `shouldPreferHostProxy` is mocked to `true` so the sidebar takes the host
 * proxy path even though jsdom serves the page from localhost.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { Chapter, ProjectMeta, StorageAdapter } from "@pubscript/core";
import { useProjectStore } from "../../store/project-store.js";

vi.mock("./host-routing.js", () => ({
  shouldPreferHostProxy: () => true,
}));

import { AISidebar } from "./AISidebar.js";

/** Minimal controllable WebSocket double. */
class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  static failOnOpen = false;

  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  sent: string[] = [];

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
    setTimeout(() => {
      if (FakeWebSocket.failOnOpen) {
        this.readyState = 3;
        this.onerror?.({});
        this.onclose?.({ code: 1006 });
        return;
      }
      this.onopen?.();
    }, 0);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.onclose?.({ code: 1000 });
  }

  /** Test helper: deliver a server event to the component. */
  emit(obj: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

describe("AISidebar host-proxy streaming transports", () => {
  let savedFetch: typeof fetch;
  let savedWebSocket: unknown;

  beforeEach(() => {
    savedFetch = globalThis.fetch;
    savedWebSocket = (globalThis as { WebSocket?: unknown }).WebSocket;
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => {};
    FakeWebSocket.instances = [];
    FakeWebSocket.failOnOpen = false;
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeWebSocket;

    const ch: Chapter = {
      id: "ch-1",
      bookId: "book-1",
      projectId: "proj-1",
      title: "Chapter One",
      order: 0,
      rev: 1,
      meta: { wordCount: 8, scenes: [], updatedAt: new Date().toISOString() },
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "The harbor light flickered against the dark tide." }],
          },
        ],
      },
    };

    useProjectStore.setState({
      adapter: { async saveDocument() {} } as unknown as StorageAdapter,
      project: { id: "proj-1", title: "WS Stream Test" } as ProjectMeta,
      chapters: [ch],
      activeChapterId: "ch-1",
      highlightedLine: null,
      highlightedText: null,
      highlightSeq: 0,
      docExternalRev: 0,
      status: "ready",
    });
  });

  afterEach(() => {
    globalThis.fetch = savedFetch;
    (globalThis as { WebSocket?: unknown }).WebSocket = savedWebSocket as typeof WebSocket;
    vi.restoreAllMocks();
  });

  async function renderAndSubmit(container: HTMLElement) {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter>
          <AISidebar />
        </MemoryRouter>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea.ps-ai-input")!;
    const form = container.querySelector<HTMLFormElement>("form.ps-ai-composer")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      setter?.call(textarea, "Stream over the host proxy");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 60));
    });
    return root;
  }

  it("streams thinking and prose over the WebSocket host proxy", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = await renderAndSubmit(container);

    const ws = FakeWebSocket.instances[0]!;
    expect(ws).toBeDefined();
    expect(ws.url).toContain("/api/ai/ws");
    const startFrame = JSON.parse(ws.sent[0] ?? "{}") as { type?: string };
    expect(startFrame.type).toBe("start");

    await act(async () => {
      ws.emit({ type: "status", status: "thinking" });
      ws.emit({ type: "reasoning", reasoning: "WS thinking trace..." });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(container.querySelector(".ps-ai-thinking-trace")?.textContent).toContain(
      "WS thinking trace...",
    );

    await act(async () => {
      ws.emit({ type: "text", text: "WS streamed reply." });
      ws.emit({ type: "done" });
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(container.textContent).toContain("WS streamed reply.");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("falls back to the SSE host proxy when the WebSocket fails to open", async () => {
    FakeWebSocket.failOnOpen = true;
    const encoder = new TextEncoder();
    let streamController!: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(ctrl) {
        streamController = ctrl;
      },
    });
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/api/ai/chat/stream")) {
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      throw new TypeError("CORS blocked");
    }) as unknown as typeof fetch;

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = await renderAndSubmit(container);

    // The WebSocket was attempted and failed before any chunk...
    expect(FakeWebSocket.instances.length).toBe(1);

    // ...so the SSE host proxy took over and streams the reply.
    await act(async () => {
      streamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ type: "text", text: "SSE fallback reply." })}\n\n`,
        ),
      );
      streamController.enqueue(encoder.encode("data: [DONE]\n\n"));
      streamController.close();
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(container.textContent).toContain("SSE fallback reply.");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("does not fall back to SSE when the WebSocket delivers an upstream provider error", async () => {
    const fetchSpy = vi.fn(async (_input: string | URL | Request) => {
      throw new Error("SSE should not be called after WS upstream error");
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = await renderAndSubmit(container);

    const ws = FakeWebSocket.instances[0]!;
    expect(ws).toBeDefined();

    await act(async () => {
      ws.emit({ type: "status", status: "connecting" });
      ws.emit({ type: "error", error: "Provider HTTP 404: model not found" });
      await new Promise((r) => setTimeout(r, 60));
    });

    const sseCalls = fetchSpy.mock.calls.filter(([url]) =>
      String(url).includes("/api/ai/chat/stream"),
    );
    expect(sseCalls.length).toBe(0);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});