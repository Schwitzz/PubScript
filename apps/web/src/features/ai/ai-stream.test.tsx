/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { Chapter, ProjectMeta, StorageAdapter } from "@pubscript/core";
import { useProjectStore } from "../../store/project-store.js";
import { AISidebar } from "./AISidebar.js";

describe("AISidebar live streaming thinking & prose (Issue #12)", () => {
  let savedFetch: typeof fetch;

  beforeEach(() => {
    savedFetch = globalThis.fetch;
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => {};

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
      project: { id: "proj-1", title: "Stream Test" } as ProjectMeta,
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
    vi.restoreAllMocks();
  });

  it("streams model thinking and live prose tokens BEFORE stream completion and persists collapsible thought process", async () => {
    const encoder = new TextEncoder();
    let streamController!: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>;
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(ctrl) {
        streamController = ctrl;
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    ) as unknown as typeof fetch;

    const container = document.createElement("div");
    document.body.appendChild(container);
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
      setter?.call(textarea, "Critique the opening line");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 30));
    });

    // Push ONLY thinking chunk first while stream remains open!
    await act(async () => {
      streamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "Analyzing pacing and harbor imagery..." } }] })}\n\n`,
        ),
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    const thinkingBox = container.querySelector(".ps-ai-thinking-trace");
    expect(thinkingBox?.textContent).toContain("Analyzing pacing and harbor imagery...");
    expect(container.querySelector(".ps-ai-thinking")?.textContent).toContain("is thinking");

    // Push live prose delta while stream is STILL open!
    await act(async () => {
      streamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "The opening imagery lands well." } }] })}\n\n`,
        ),
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    const liveBubble = container.querySelector(".ps-ai-msg--streaming");
    expect(liveBubble?.textContent).toContain("The opening imagery lands well.");

    // Close stream with [DONE]
    await act(async () => {
      streamController.enqueue(encoder.encode("data: [DONE]\n\n"));
      streamController.close();
      await new Promise((r) => setTimeout(r, 60));
    });

    // Live indicator is gone; completed message persists collapsible Thought process
    expect(container.querySelector(".ps-ai-msg--streaming")).toBeNull();
    const thoughtDetails = container.querySelector(".ps-ai-thought-details");
    expect(thoughtDetails).not.toBeNull();
    expect(thoughtDetails?.textContent).toContain("Analyzing pacing and harbor imagery...");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("falls back to /api/ai/chat/stream SSE proxy when direct provider fetch fails (CORS / remote)", async () => {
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
      setter?.call(textarea, "Stream via host proxy");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 30));
    });

    await act(async () => {
      streamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ type: "status", status: "thinking" })}\n\n`,
        ),
      );
      streamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ type: "reasoning", reasoning: "Host-proxied thinking trace..." })}\n\n`,
        ),
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(container.querySelector(".ps-ai-thinking-trace")?.textContent).toContain(
      "Host-proxied thinking trace...",
    );

    await act(async () => {
      streamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ type: "text", text: "Proxy reply text." })}\n\n`,
        ),
      );
      streamController.enqueue(encoder.encode("data: [DONE]\n\n"));
      streamController.close();
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(container.textContent).toContain("Proxy reply text.");
    expect(container.querySelector(".ps-ai-thought-details")?.textContent).toContain(
      "Host-proxied thinking trace...",
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
