/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { Chapter, ProjectMeta, StorageAdapter } from "@pubscript/core";
import { useProjectStore } from "../../store/project-store.js";
import { useSettings, DEFAULT_AI_PROVIDERS } from "../../store/settings.js";
import { AISidebar } from "./AISidebar.js";

describe("AISidebar vision toggle & multimodal image attachments (v0.3.2)", () => {
  let savedFetch: typeof fetch;
  let savedWebSocket: typeof WebSocket | undefined;

  beforeEach(() => {
    savedFetch = globalThis.fetch;
    savedWebSocket = globalThis.WebSocket;
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => {};

    // Force SSE fallback in jsdom so fetch captures the request body deterministically
    (globalThis as unknown as { WebSocket?: unknown }).WebSocket = undefined;

    const ch: Chapter = {
      id: "ch-vis-1",
      bookId: "book-1",
      projectId: "proj-vis-1",
      title: "Chapter One",
      order: 0,
      rev: 1,
      meta: { wordCount: 6, scenes: [], updatedAt: new Date().toISOString() },
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "She stood beneath the neon awning." }],
          },
        ],
      },
    };

    useProjectStore.setState({
      adapter: { async saveDocument() {} } as unknown as StorageAdapter,
      project: { id: "proj-vis-1", title: "Vision Test" } as ProjectMeta,
      chapters: [ch],
      activeChapterId: "ch-vis-1",
      highlightedLine: null,
      highlightedText: null,
      highlightSeq: 0,
      docExternalRev: 0,
      status: "ready",
    });

    useSettings.setState({
      aiProviders: DEFAULT_AI_PROVIDERS.map((p) => ({ ...p, visionEnabled: false })),
      activeProviderId: DEFAULT_AI_PROVIDERS[0]!.id,
      activeModel: DEFAULT_AI_PROVIDERS[0]!.defaultModel,
    });
  });

  afterEach(() => {
    globalThis.fetch = savedFetch;
    (globalThis as unknown as { WebSocket?: typeof WebSocket | undefined }).WebSocket = savedWebSocket;
    vi.restoreAllMocks();
  });

  it("omits the image attachment button when visionEnabled is false", async () => {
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

    expect(container.querySelector("button.ps-ai-attach-btn")).toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("shows attachment button when visionEnabled is true and sends multimodal image_url payload", async () => {
    useSettings.setState({
      aiProviders: DEFAULT_AI_PROVIDERS.map((p, idx) =>
        idx === 0 ? { ...p, visionEnabled: true } : { ...p, visionEnabled: false },
      ),
      activeProviderId: DEFAULT_AI_PROVIDERS[0]!.id,
      activeModel: DEFAULT_AI_PROVIDERS[0]!.defaultModel,
    });

    let capturedBody: Record<string, unknown> | null = null;
    const encoder = new TextEncoder();
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof init?.body === "string") {
        capturedBody = JSON.parse(init.body) as Record<string, unknown>;
      }
      const stream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrl.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "text", text: "Sharp jawline, rain-slicked trenchcoat." })}\n\n` +
                `data: ${JSON.stringify({ type: "done" })}\n\n` +
                `data: [DONE]\n\n`,
            ),
          );
          ctrl.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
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

    const attachBtn = container.querySelector<HTMLButtonElement>("button.ps-ai-attach-btn");
    expect(attachBtn).not.toBeNull();

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="image/*"]')!;
    expect(fileInput).not.toBeNull();

    const fakeFile = new File(["fake-jpeg-bytes"], "character-ref.jpg", { type: "image/jpeg" });
    Object.defineProperty(fileInput, "files", { value: [fakeFile], configurable: true });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    });

    // Thumbnail preview chip should appear
    expect(container.querySelector(".ps-ai-attach-chip")).not.toBeNull();

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea.ps-ai-input")!;
    const form = container.querySelector<HTMLFormElement>("form.ps-ai-composer")!;

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(textarea, "Describe this character's face and coat.");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(capturedBody).not.toBeNull();
    const sentMessages = (capturedBody as unknown as { messages: Array<{ role: string; content: unknown }> }).messages;
    const lastUser = sentMessages[sentMessages.length - 1]!;
    expect(lastUser.role).toBe("user");
    expect(Array.isArray(lastUser.content)).toBe(true);
    const parts = lastUser.content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
    expect(parts[0]?.type).toBe("text");
    expect(parts[0]?.text).toContain("Describe this character's face and coat.");
    expect(parts[1]?.type).toBe("image_url");
    expect(parts[1]?.image_url?.url.startsWith("data:image/jpeg;base64,")).toBe(true);

    // User bubble should render the attached image thumbnail
    expect(container.querySelector(".ps-ai-msg-image")).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
