/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import type { Chapter, ProjectMeta, StorageAdapter } from "@pubscript/core";
import { useProjectStore } from "../store/project-store.js";
import { WritingView } from "./WritingView.js";

describe("WritingView Spell/Grammar Check across chapter switches (Issue #11)", () => {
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

    const ch1: Chapter = {
      id: "ch-1",
      bookId: "book-1",
      projectId: "proj-1",
      title: "Scene 1",
      order: 0,
      rev: 1,
      meta: { wordCount: 4, scenes: [], updatedAt: new Date().toISOString() },
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Scene one contains zqxwvtypo." }],
          },
        ],
      },
    };
    const ch2: Chapter = {
      id: "ch-2",
      bookId: "book-1",
      projectId: "proj-1",
      title: "Scene 2",
      order: 1,
      rev: 1,
      meta: { wordCount: 4, scenes: [], updatedAt: new Date().toISOString() },
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Scene two contains blorbqtypo instead." }],
          },
        ],
      },
    };

    const mockAdapter = {
      async saveDocument() {},
    } as unknown as StorageAdapter;

    useProjectStore.setState({
      adapter: mockAdapter,
      project: { id: "proj-1", title: "Test Novel" } as ProjectMeta,
      chapters: [ch1, ch2],
      activeChapterId: "ch-1",
      highlightedLine: null,
      highlightedText: null,
      highlightSeq: 0,
      docExternalRev: 0,
      status: "ready",
    });
  });

  it("refreshes CheckPanel issues when switching from Scene 1 to Scene 2 without keeping stale Scene 1 flags", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <WritingView />
        </MemoryRouter>,
      );
    });

    // Wait for Hunspell WASM initialization + initial check of Scene 1
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700));
    });

    const toggleBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle Spell and Grammar Panel"]',
    );
    expect(toggleBtn).not.toBeNull();
    await act(async () => {
      toggleBtn!.click();
    });

    const panelText1 = container.querySelector(".ps-check")?.textContent ?? "";
    expect(panelText1).toContain("zqxwvtypo");
    expect(panelText1).not.toContain("blorbqtypo");

    // Switch active chapter to Scene 2 via the chapter dropdown
    const chapterSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Active Chapter"]',
    );
    expect(chapterSelect).not.toBeNull();
    await act(async () => {
      chapterSelect!.value = "ch-2";
      chapterSelect!.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 250));
    });

    const panelText2 = container.querySelector(".ps-check")?.textContent ?? "";
    expect(panelText2).toContain("blorbqtypo");
    expect(panelText2).not.toContain("zqxwvtypo");

    // Verify the wavy decoration in the editor also switched to Scene 2 ("blorbqtypo")
    const spellDecos = Array.from(container.querySelectorAll(".ps-spell-deco")).map(
      (el) => el.textContent,
    );
    expect(spellDecos).toContain("blorbqtypo");
    expect(spellDecos).not.toContain("zqxwvtypo");

    // Clicking the flagged word in Scene 2 selects/focuses it in the current view
    const wordBtn = Array.from(container.querySelectorAll<HTMLButtonElement>(".ps-check-word")).find(
      (b) => b.textContent?.includes("blorbqtypo"),
    );
    expect(wordBtn).toBeDefined();
    await act(async () => {
      wordBtn!.click();
    });

    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });
});
