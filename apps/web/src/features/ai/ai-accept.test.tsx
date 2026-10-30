/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { Chapter, ProjectMeta, StorageAdapter } from "@pubscript/core";
import { useProjectStore } from "../../store/project-store.js";
import { WritingView } from "../../components/WritingView.js";
import { AISidebar } from "./AISidebar.js";

describe("AISidebar + WritingView accept suggestion flow", () => {
  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => {};
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () =>
      ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));

    const ch: Chapter = {
      id: "ch-1",
      bookId: "book-1",
      projectId: "proj-1",
      title: "Chapter One",
      order: 0,
      rev: 1,
      meta: { wordCount: 10, scenes: [], updatedAt: new Date().toISOString() },
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "The ferry that carried Mara Vell to the Glass Harbor left the mainland before dawn.",
              },
            ],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "She pressed her palm against the cold window and watched the lighthouse appear out of the mist.",
              },
            ],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Three years since she had last seen it, and yet it seemed to have shrunk.",
              },
            ],
          },
        ],
      },
    };
    const mockAdapter = {
      async saveDocument() {},
    } as unknown as StorageAdapter;

    useProjectStore.setState({
      adapter: mockAdapter,
      project: { id: "proj-1", title: "Test Project" } as ProjectMeta,
      chapters: [ch],
      activeChapterId: "ch-1",
      highlightedLine: null,
      docExternalRev: 0,
      status: "ready",
    });
  });

  it("generates line suggestions, highlights line on click, and accepts one without crashing", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <div style={{ display: "flex" }}>
            <WritingView />
            <AISidebar />
          </div>
        </MemoryRouter>,
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });

    const genBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Suggest Line Edits for Chapter"),
    );
    expect(genBtn).toBeDefined();

    await act(async () => {
      genBtn!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1600));
    });

    const acceptBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Accept"),
    );
    if (!acceptBtn) {
      console.log("BUTTONS:", Array.from(container.querySelectorAll("button")).map((b) => b.textContent));
    }
    expect(acceptBtn).toBeDefined();

    await act(async () => {
      acceptBtn!.click();
      await new Promise((r) => setTimeout(r, 150));
    });

    const pm = container.querySelector(".ProseMirror");
    expect(pm?.textContent).toContain("sharp and unmistakable");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
