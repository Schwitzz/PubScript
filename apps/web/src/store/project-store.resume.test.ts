/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach } from "vitest";
import type { Book, Chapter, ProjectMeta, StorageAdapter } from "@pubscript/core";
import { useProjectStore } from "./project-store.js";

function makeChapter(id: string, title: string, order: number): Chapter {
  return {
    id,
    bookId: "book-1",
    projectId: "proj-resume",
    title,
    order,
    rev: 1,
    meta: { wordCount: 5, scenes: [], updatedAt: new Date().toISOString() },
    doc: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: `Body of ${title}` }] }],
    },
  };
}

describe("ProjectStore pick-up-where-you-left-off (Issue #16)", () => {
  const ch1 = makeChapter("ch-1", "Chapter 1", 0);
  const ch2 = makeChapter("ch-2", "Chapter 2", 1);
  const ch3 = makeChapter("ch-3", "Chapter 3", 2);
  const proj = {
    id: "proj-resume",
    title: "Resume Novel",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as unknown as ProjectMeta;
  const book: Book = {
    id: "book-1",
    projectId: proj.id,
    title: "Book One",
    order: 0,
    chapters: [ch1, ch2, ch3],
  };

  let mockAdapter: StorageAdapter;

  beforeEach(() => {
    localStorage.clear();
    mockAdapter = {
      listProjects: async () => [proj],
      listBooks: async () => [book],
      listChapters: async () => [ch1, ch2, ch3],
      listEntities: async () => [],
      listPlotBeats: async () => [],
      getBoard: async () => ({ id: "b1", projectId: proj.id, nodes: [], edges: [] }),
      saveDocument: async () => {},
    } as unknown as StorageAdapter;

    useProjectStore.setState({
      adapter: mockAdapter,
      projects: [proj],
      project: proj,
      activeBookId: book.id,
      chapters: [ch1, ch2, ch3],
      activeChapterId: ch1.id,
      status: "ready",
    });
  });

  it("keeps the active chapter when Write remounts and calls init()", async () => {
    await useProjectStore.getState().selectChapter("ch-3");
    expect(useProjectStore.getState().activeChapterId).toBe("ch-3");

    // Simulates navigating away to Entities/Plot/Settings and back to Write
    await useProjectStore.getState().init();
    expect(useProjectStore.getState().activeChapterId).toBe("ch-3");
  });

  it("restores the last viewed chapter when reopening a project", async () => {
    await useProjectStore.getState().selectChapter("ch-2");
    expect(localStorage.getItem("pubscript.active-chapter.v1.proj-resume")).toBe("ch-2");

    // Reset in-memory activeChapterId as if switching away and returning
    useProjectStore.setState({ activeChapterId: null });
    await useProjectStore.getState().openProject("proj-resume");
    expect(useProjectStore.getState().activeChapterId).toBe("ch-2");
  });
});
