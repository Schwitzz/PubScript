/**
 * Project store — the single source of truth for the writing experience.
 *
 * Wraps a `StorageAdapter` (offline-first `storageLocal` by default) and owns:
 *   - the active project and its chapters,
 *   - the active chapter,
 *   - the autosave engine (`createAutosave`) that persists edits.
 *
 * The editor (`WritingView`) reads the active chapter and calls `scheduleSave`
 * on every update; the store debounces the writes through the adapter.
 */
import {
  createAutosave,
  type AutosaveState,
  type Chapter,
  type DocumentRef,
  type ProjectMeta,
  type StorageAdapter,
} from "@pubscript/core";
import { storageLocal } from "@pubscript/core/local";
import { create } from "zustand";
import { seedDemoProject } from "./seed.js";

interface ProjectStore {
  // --- state ---
  adapter: StorageAdapter | null;
  project: ProjectMeta | null;
  chapters: Chapter[];
  activeChapterId: string | null;
  status: "idle" | "loading" | "ready";
  error: string | null;
  autosave: AutosaveState;

  // --- actions ---
  /** Load the project (seed a demo if empty) and select the first chapter. */
  init: () => Promise<void>;
  /** Switch the active chapter, flushing any pending edits first. */
  selectChapter: (id: string) => Promise<void>;
  /** Queue a debounced save of a chapter document. */
  scheduleSave: (ref: DocumentRef) => void;
  /** Flush any pending save immediately (beforeunload / chapter switch). */
  flushAutosave: () => void;
}

export const useProjectStore = create<ProjectStore>((set) => {
  let autosave: ReturnType<typeof createAutosave> | null = null;

  return {
    adapter: null,
    project: null,
    chapters: [],
    activeChapterId: null,
    status: "idle",
    error: null,
    autosave: { dirty: false, saving: false, lastSavedAt: null, status: "saved" },

    init: async () => {
      set({ status: "loading", error: null });
      try {
        const adapter = storageLocal;
        let projects = await adapter.listProjects();
        if (projects.length === 0) {
          await seedDemoProject(adapter);
          projects = await adapter.listProjects();
        }
        if (projects.length === 0) {
          throw new Error("No projects found.");
        }
        const project = projects[0]!;
        const books = await adapter.listBooks(project.id);
        const book = books[0];
        const chapters = book ? await adapter.listChapters(book.id) : [];

        autosave = createAutosave(adapter);
        autosave.onStatus((status) => set({ autosave: status }));

        const activeChapterId = chapters.length > 0 ? chapters[0]!.id : null;
        set({ adapter, project, chapters, activeChapterId, status: "ready" });
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e), status: "ready" });
      }
    },

    selectChapter: async (id) => {
      // Flush pending edits so switching chapters never drops unsaved work.
      if (autosave) {
        await autosave.flush();
      }
      set({ activeChapterId: id });
    },

    scheduleSave: (ref) => {
      if (autosave) {
        autosave.save(ref);
      }
    },

    flushAutosave: () => {
      if (autosave) {
        void autosave.flush();
      }
    },
  };
});
