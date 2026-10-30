/**
 * Project store — the single source of truth for the writing experience.
 *
 * Wraps a `StorageAdapter` (offline-first `storageLocal` by default) and owns:
 *   - all projects and the active project,
 *   - the active project's books and chapters,
 *   - the active chapter,
 *   - the autosave engine (`createAutosave`) that persists edits.
 */
import {
  createAutosave,
  createPlotBeat,
  type AutosaveState,
  type Board,
  type Chapter,
  type DocumentRef,
  type Entity,
  type FlowNode,
  type FlowEdge,
  type PlotBeat,
  type ProjectMeta,
  type StorageAdapter,
} from "@pubscript/core";
import { storageLocal } from "@pubscript/core/local";
import { createUlid } from "@pubscript/core";
import { create } from "zustand";
import { seedDemoProject } from "./seed.js";
import { PLOT_TEMPLATES } from "../features/plot/templates.js";

const ACTIVE_PROJECT_KEY = "pubscript.activeProjectId";

export interface ProjectSummaryStats {
  wordCount: number;
  chapterCount: number;
}

export interface CreateProjectScaffoldOptions {
  title: string;
  coverColor?: string;
  templateId?: string; // "three-act" | "save-the-cat" | "seven-point" | "custom" | "none"
  chapterTitles?: string[];
  chapterCount?: number;
  premiseNote?: string;
}

function countDocWords(doc: { content?: Array<Record<string, unknown>> } | undefined): number {
  if (!doc) return 0;
  let total = 0;
  const walk = (node: Record<string, unknown>) => {
    if (typeof node.text === "string") {
      total += node.text.trim().split(/\s+/).filter(Boolean).length;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        if (child && typeof child === "object") walk(child as Record<string, unknown>);
      }
    }
  };
  walk(doc as unknown as Record<string, unknown>);
  return total;
}

interface ProjectStore {
  // --- state ---
  adapter: StorageAdapter | null;
  projects: ProjectMeta[];
  projectStats: Record<string, ProjectSummaryStats>;
  project: ProjectMeta | null;
  activeBookId: string | null;
  chapters: Chapter[];
  activeChapterId: string | null;
  highlightedLine: number | null;
  highlightSeq: number;
  docExternalRev: number;
  status: "idle" | "loading" | "ready";
  error: string | null;
  autosave: AutosaveState;

  // --- entities (Chunk #4) ---
  entities: Entity[];
  entitiesLoaded: boolean;

  // --- plot beats (Chunk #5) ---
  plotBeats: PlotBeat[];
  plotBeatsLoaded: boolean;

  // --- whiteboard (Chunk #5) ---
  board: Board | null;
  boardLoaded: boolean;

  // --- actions ---
  /** Load the project (seed a demo if empty) and select the first chapter. */
  init: () => Promise<void>;
  /** Refresh the project list and per-project stats. */
  loadProjects: () => Promise<void>;
  /** Open a project by id and load its chapters, entities, beats, and board. */
  openProject: (id: string) => Promise<void>;
  /** Create a new project with optional structural template and chapter skeleton. */
  createProjectWithScaffold: (opts: CreateProjectScaffoldOptions) => Promise<ProjectMeta>;
  /** Delete a project by id. */
  deleteProject: (id: string) => Promise<void>;

  /** Switch the active chapter, flushing any pending edits first. */
  selectChapter: (id: string) => Promise<void>;
  /** Create a new chapter in the active project. */
  createChapter: (title?: string) => Promise<Chapter | null>;
  /** Rename a chapter in the active project. */
  renameChapter: (id: string, title: string) => Promise<void>;
  /** Delete a chapter in the active project. */
  deleteChapter: (id: string) => Promise<void>;
  /** Queue a debounced save of a chapter document. */
  scheduleSave: (ref: DocumentRef) => void;
  /** Flush any pending save immediately (beforeunload / chapter switch). */
  flushAutosave: () => void;
  /** Highlight a 1-based line number on the writing surface (or null to clear). */
  setHighlightedLine: (line: number | null) => void;
  /** Apply an AI suggestion edit to a 1-based line number in the active chapter. */
  applyLineEdit: (opts: {
    chapterId?: string;
    lineNumber?: number;
    originalText?: string;
    newText: string;
  }) => Promise<boolean>;

  // --- entity actions ---
  loadEntities: (kind?: string) => Promise<void>;
  createEntity: (kind: string) => Promise<Entity>;
  updateEntity: (entity: Entity) => Promise<void>;
  deleteEntity: (id: string) => Promise<void>;

  // --- whiteboard actions (Chunk #5) ---
  loadBoard: () => Promise<void>;
  saveBoard: (board: Board) => Promise<void>;
  addBoardNode: (node: FlowNode) => Promise<void>;
  updateBoardNode: (node: FlowNode) => Promise<void>;
  deleteBoardNode: (id: string) => Promise<void>;
  addBoardEdge: (edge: FlowEdge) => Promise<void>;
  deleteBoardEdge: (id: string) => Promise<void>;

  // --- plot beat actions (Chunk #5) ---
  loadPlotBeats: () => Promise<void>;
  savePlotBeat: (beat: PlotBeat) => Promise<void>;
  deletePlotBeat: (id: string) => Promise<void>;
  reorderPlotBeats: (beats: PlotBeat[]) => Promise<void>;
}

/** Build a blank entity of the given kind for the active project. */
function emptyEntity(kind: string, projectId: string): Entity {
  const id = createUlid();
  if (kind === "character") {
    return {
      id,
      projectId,
      name: "",
      role: "",
      bio: "",
      appearance: "",
      voice: "",
      relationships: [],
      arc: "",
      status: "active",
      tags: [],
    };
  }
  if (kind === "note") {
    return { id, projectId, body: "", pinned: false, tags: [] };
  }
  return { id, projectId, kind: "location", name: "", fields: {} };
}

export const useProjectStore = create<ProjectStore>((set, get) => {
  let autosave: ReturnType<typeof createAutosave> | null = null;

  async function computeAllProjectStats(
    adapter: StorageAdapter,
    projects: ProjectMeta[],
  ): Promise<Record<string, ProjectSummaryStats>> {
    const stats: Record<string, ProjectSummaryStats> = {};
    for (const p of projects) {
      try {
        const books = await adapter.listBooks(p.id);
        let chapterCount = 0;
        let wordCount = 0;
        for (const b of books) {
          const chs = await adapter.listChapters(b.id);
          chapterCount += chs.length;
          for (const ch of chs) {
            wordCount += countDocWords(ch.doc);
          }
        }
        stats[p.id] = { wordCount, chapterCount };
      } catch {
        stats[p.id] = { wordCount: 0, chapterCount: 0 };
      }
    }
    return stats;
  }

  return {
    adapter: null,
    projects: [],
    projectStats: {},
    project: null,
    activeBookId: null,
    chapters: [],
    activeChapterId: null,
    highlightedLine: null,
    highlightSeq: 0,
    docExternalRev: 0,
    status: "idle",
    error: null,
    autosave: { dirty: false, saving: false, lastSavedAt: null, status: "saved" },
    entities: [],
    entitiesLoaded: false,
    plotBeats: [],
    plotBeatsLoaded: false,
    board: null,
    boardLoaded: false,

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

        let preferredId: string | null = null;
        try {
          preferredId = localStorage.getItem(ACTIVE_PROJECT_KEY);
        } catch {
          /* ignore */
        }
        const project =
          (preferredId ? projects.find((p) => p.id === preferredId) : undefined) ??
          projects[0]!;

        const books = await adapter.listBooks(project.id);
        const book = books[0];
        const chapters = book ? await adapter.listChapters(book.id) : [];

        autosave = createAutosave(adapter);
        autosave.onStatus((status) => set({ autosave: status }));

        const activeChapterId = chapters.length > 0 ? chapters[0]!.id : null;
        const projectStats = await computeAllProjectStats(adapter, projects);

        set({
          adapter,
          projects,
          projectStats,
          project,
          activeBookId: book?.id ?? null,
          chapters,
          activeChapterId,
          status: "ready",
        });

        await get().loadEntities();
        await get().loadPlotBeats();
        await get().loadBoard();
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e), status: "ready" });
      }
    },

    loadProjects: async () => {
      const adapter = get().adapter ?? storageLocal;
      const projects = await adapter.listProjects();
      const projectStats = await computeAllProjectStats(adapter, projects);
      set({ adapter, projects, projectStats });
    },

    openProject: async (id: string) => {
      if (autosave) {
        await autosave.flush();
      }
      const adapter = get().adapter ?? storageLocal;
      const projects = await adapter.listProjects();
      const target = projects.find((p) => p.id === id);
      if (!target) return;

      try {
        localStorage.setItem(ACTIVE_PROJECT_KEY, target.id);
      } catch {
        /* ignore */
      }

      let books = await adapter.listBooks(target.id);
      let book = books[0];
      if (!book) {
        book = await adapter.createBook({ projectId: target.id, title: "Book One" });
        books = [book];
      }
      const chapters = await adapter.listChapters(book.id);
      const activeChapterId = chapters.length > 0 ? chapters[0]!.id : null;
      const projectStats = await computeAllProjectStats(adapter, projects);

      set({
        adapter,
        projects,
        projectStats,
        project: target,
        activeBookId: book.id,
        chapters,
        activeChapterId,
        entitiesLoaded: false,
        plotBeatsLoaded: false,
        boardLoaded: false,
      });

      await get().loadEntities();
      await get().loadPlotBeats();
      await get().loadBoard();
    },

    createProjectWithScaffold: async (opts: CreateProjectScaffoldOptions) => {
      if (autosave) {
        await autosave.flush();
      }
      const adapter = get().adapter ?? storageLocal;
      const created = await adapter.createProject({
        title: opts.title.trim() || "Untitled Project",
        cover: { color: opts.coverColor ?? "#7c8bf5" },
      });

      const book = await adapter.createBook({
        projectId: created.id,
        title: "Book One",
      });

      const titles =
        opts.chapterTitles && opts.chapterTitles.length > 0
          ? opts.chapterTitles
          : Array.from({ length: Math.max(1, opts.chapterCount ?? 3) }, (_, i) => `Chapter ${i + 1}`);

      for (const chTitle of titles) {
        await adapter.saveDocument({
          id: createUlid(),
          projectId: created.id,
          bookId: book.id,
          title: chTitle,
          doc: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: `Begin writing ${chTitle} here…` }],
              },
            ],
          },
          rev: 0,
        });
      }

      if (opts.templateId && opts.templateId !== "none") {
        const template = PLOT_TEMPLATES.find((t) => t.id === opts.templateId);
        if (template) {
          for (const [i, b] of template.beats.entries()) {
            const beat = createPlotBeat(
              createUlid(),
              created.id,
              b.title,
              b.act,
              b.type,
              i,
              b.body ?? "",
            );
            await adapter.savePlotBeat(beat);
          }
        } else if (opts.templateId === "custom") {
          const customBeats = [
            createPlotBeat(createUlid(), created.id, "Act I — Opening Hook", 1, "setup", 0, "Establish protagonist, setting, and central tension."),
            createPlotBeat(createUlid(), created.id, "Act II — Central Complication", 2, "turn", 0, "Escalate stakes and test the protagonist's resolve."),
            createPlotBeat(createUlid(), created.id, "Act III — Climax & Resolution", 3, "climax", 0, "Bring the conflict to its decisive conclusion."),
          ];
          for (const beat of customBeats) {
            await adapter.savePlotBeat(beat);
          }
        }
      }

      if (opts.premiseNote && opts.premiseNote.trim()) {
        await adapter.saveEntity({
          id: createUlid(),
          projectId: created.id,
          body: opts.premiseNote.trim(),
          pinned: true,
          tags: ["premise", "overview"],
        });
      }

      await adapter.saveBoard({
        id: `board-${created.id}`,
        projectId: created.id,
        nodes: [
          {
            id: createUlid(),
            type: "note",
            position: { x: 120, y: 120 },
            data: {
              title: created.title,
              text: created.title,
              body: opts.premiseNote?.trim() || "Central story premise",
            },
          },
        ],
        edges: [],
      });

      await get().openProject(created.id);
      const meta = get().projects.find((p) => p.id === created.id) ?? {
        ...created,
        perm: "edit" as const,
        owned: true,
      };
      return meta;
    },

    deleteProject: async (id: string) => {
      const adapter = get().adapter ?? storageLocal;
      if (adapter.deleteProject) {
        await adapter.deleteProject(id);
      }
      let remaining = await adapter.listProjects();
      if (remaining.length === 0) {
        await seedDemoProject(adapter);
        remaining = await adapter.listProjects();
      }
      const currentActive = get().project?.id;
      if (currentActive === id) {
        await get().openProject(remaining[0]!.id);
      } else {
        const projectStats = await computeAllProjectStats(adapter, remaining);
        set({ projects: remaining, projectStats });
      }
    },

    selectChapter: async (id) => {
      if (autosave) {
        await autosave.flush();
      }
      set({ activeChapterId: id });
    },

    createChapter: async (title) => {
      const { adapter, project, activeBookId, chapters } = get();
      if (!adapter || !project) return null;
      let bookId = activeBookId;
      if (!bookId) {
        const books = await adapter.listBooks(project.id);
        bookId = books[0]?.id ?? (await adapter.createBook({ projectId: project.id, title: "Book One" })).id;
      }
      const id = createUlid();
      const chTitle = title?.trim() || `Chapter ${chapters.length + 1}`;
      await adapter.saveDocument({
        id,
        projectId: project.id,
        bookId,
        title: chTitle,
        doc: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
        },
        rev: 0,
      });
      const updatedChapters = await adapter.listChapters(bookId);
      set({
        activeBookId: bookId,
        chapters: updatedChapters,
        activeChapterId: id,
      });
      return updatedChapters.find((c) => c.id === id) ?? null;
    },

    renameChapter: async (id, title) => {
      const { adapter, project, chapters } = get();
      if (!adapter || !project) return;
      const target = chapters.find((c) => c.id === id);
      if (!target) return;
      await adapter.saveDocument({
        id: target.id,
        projectId: project.id,
        bookId: target.bookId,
        title: title.trim() || target.title,
        doc: target.doc,
        rev: target.rev,
      });
      set((state) => ({
        chapters: state.chapters.map((c) =>
          c.id === id ? { ...c, title: title.trim() || c.title } : c,
        ),
      }));
    },

    deleteChapter: async (id) => {
      const { adapter, chapters, activeChapterId } = get();
      if (!adapter || chapters.length <= 1) return;
      if (adapter.deleteChapter) {
        await adapter.deleteChapter(id);
      }
      const nextChapters = chapters.filter((c) => c.id !== id);
      const nextActive =
        activeChapterId === id ? (nextChapters[0]?.id ?? null) : activeChapterId;
      set({ chapters: nextChapters, activeChapterId: nextActive });
    },

    scheduleSave: (ref) => {
      // Keep the in-memory chapter doc updated so switching tabs or counting words stays live.
      set((state) => {
        const nextChapters = state.chapters.map((c) =>
          c.id === ref.id ? { ...c, doc: ref.doc, title: ref.title } : c,
        );
        const totalWords = nextChapters.reduce((sum, ch) => sum + countDocWords(ch.doc), 0);
        const nextStats = state.project
          ? {
              ...state.projectStats,
              [state.project.id]: {
                wordCount: totalWords,
                chapterCount: nextChapters.length,
              },
            }
          : state.projectStats;
        return { chapters: nextChapters, projectStats: nextStats };
      });
      if (autosave) {
        autosave.save(ref);
      }
    },

    flushAutosave: () => {
      if (autosave) {
        void autosave.flush();
      }
    },

    setHighlightedLine: (line) => {
      set((state) => ({
        highlightedLine: line,
        highlightSeq: state.highlightSeq + 1,
      }));
    },

    applyLineEdit: async ({ chapterId, lineNumber, originalText, newText }) => {
      const { adapter, project, chapters, activeChapterId } = get();
      if (!adapter || !project) return false;
      const targetId = chapterId ?? activeChapterId ?? chapters[0]?.id;
      const targetChapter = chapters.find((c) => c.id === targetId);
      if (!targetChapter) return false;

      const blocks = Array.isArray(targetChapter.doc.content)
        ? targetChapter.doc.content.map((b) => ({ ...b }))
        : [];
      if (blocks.length === 0) return false;

      const extractBlockText = (b: Record<string, unknown>): string => {
        const parts: string[] = [];
        const walk = (n: Record<string, unknown>) => {
          if (typeof n.text === "string") parts.push(n.text);
          if (Array.isArray(n.content)) {
            for (const c of n.content) {
              if (c && typeof c === "object") walk(c as Record<string, unknown>);
            }
          }
        };
        walk(b);
        return parts.join("");
      };

      let targetIndex =
        lineNumber != null && lineNumber >= 1 && lineNumber <= blocks.length
          ? lineNumber - 1
          : -1;

      if (originalText && originalText.trim()) {
        const needle = originalText.trim();
        if (
          targetIndex === -1 ||
          !extractBlockText(blocks[targetIndex]! as unknown as Record<string, unknown>).includes(needle)
        ) {
          const foundIdx = blocks.findIndex((b) =>
            extractBlockText(b as unknown as Record<string, unknown>).includes(needle),
          );
          if (foundIdx !== -1) targetIndex = foundIdx;
        }
      }

      if (targetIndex === -1) {
        targetIndex = 0;
      }

      const oldBlock = blocks[targetIndex]! as unknown as Record<string, unknown>;
      const oldFullText = extractBlockText(oldBlock);
      const updatedLineText = (
        originalText &&
        originalText.trim() &&
        oldFullText.includes(originalText.trim()) &&
        oldFullText.trim() !== originalText.trim()
          ? oldFullText.replace(originalText.trim(), newText)
          : newText
      ).trim();

      const safeType =
        oldBlock.type === "heading" || oldBlock.type === "codeBlock"
          ? (oldBlock.type as string)
          : "paragraph";

      blocks[targetIndex] = {
        type: safeType,
        ...(oldBlock.attrs && typeof oldBlock.attrs === "object"
          ? { attrs: oldBlock.attrs as Record<string, unknown> }
          : {}),
        ...(updatedLineText
          ? { content: [{ type: "text", text: updatedLineText }] }
          : {}),
      };

      const nextDoc = {
        ...targetChapter.doc,
        content: blocks,
      };

      await adapter.saveDocument({
        id: targetChapter.id,
        projectId: project.id,
        bookId: targetChapter.bookId,
        title: targetChapter.title,
        doc: nextDoc,
        rev: targetChapter.rev,
      });

      set((state) => ({
        activeChapterId: targetChapter.id,
        highlightedLine: targetIndex + 1,
        highlightSeq: state.highlightSeq + 1,
        docExternalRev: state.docExternalRev + 1,
        chapters: state.chapters.map((c) =>
          c.id === targetChapter.id ? { ...c, doc: nextDoc, rev: c.rev + 1 } : c,
        ),
      }));
      return true;
    },

    loadEntities: async (kind) => {
      const { adapter, project } = get();
      if (!adapter || !project) return;
      const entities = await adapter.listEntities(project.id, kind);
      set({ entities, entitiesLoaded: true });
    },

    createEntity: async (kind) => {
      const { adapter, project } = get();
      if (!adapter || !project) throw new Error("No active project.");
      const entity = emptyEntity(kind, project.id);
      await adapter.saveEntity(entity);
      set((state) => ({ entities: [...state.entities, entity] }));
      return entity;
    },

    updateEntity: async (entity) => {
      const { adapter } = get();
      if (!adapter) throw new Error("No storage adapter.");
      await adapter.saveEntity(entity);
      set((state) => ({
        entities: state.entities.map((e) => (e.id === entity.id ? entity : e)),
      }));
    },

    deleteEntity: async (id) => {
      const { adapter, project } = get();
      if (!adapter || !project) throw new Error("No active project.");
      const entity = get().entities.find((e) => e.id === id);
      if (entity) {
        const kind = "fields" in entity ? "world" : "body" in entity ? "note" : "character";
        await adapter.deleteEntity(project.id, kind, id);
      }
      set((state) => ({
        entities: state.entities.filter((e) => e.id !== id),
      }));
    },

    // --- plot beats (Chunk #5) ---
    loadPlotBeats: async () => {
      const { adapter, project } = get();
      if (!adapter || !project) return;
      const plotBeats = await adapter.listPlotBeats(project.id);
      set({ plotBeats, plotBeatsLoaded: true });
    },

    savePlotBeat: async (beat: PlotBeat) => {
      const { adapter } = get();
      if (!adapter) throw new Error("No storage adapter.");
      await adapter.savePlotBeat(beat);
      set((state) => ({
        plotBeats: [
          ...state.plotBeats.filter((b) => b.id !== beat.id),
          beat,
        ],
      }));
    },

    deletePlotBeat: async (id: string) => {
      const { adapter, project } = get();
      if (!adapter || !project) throw new Error("No active project.");
      await adapter.deletePlotBeat(project.id, id);
      set((state) => ({
        plotBeats: state.plotBeats.filter((b) => b.id !== id),
      }));
    },

    reorderPlotBeats: async (beats: PlotBeat[]) => {
      const { adapter } = get();
      if (!adapter) throw new Error("No storage adapter.");
      const now = new Date().toISOString();
      for (const beat of beats) {
        const updated = { ...beat, order: beat.order, updatedAt: now };
        await adapter.savePlotBeat(updated);
      }
      set({ plotBeats: beats });
    },

    // --- whiteboard (Chunk #5) ---
    loadBoard: async () => {
      const { adapter, project } = get();
      if (!adapter || !project) return;
      const board = await adapter.getBoard(project.id);
      set({
        board: board ?? { id: `board-${project.id}`, projectId: project.id, nodes: [], edges: [] },
        boardLoaded: true,
      });
    },

    saveBoard: async (board: Board) => {
      const { adapter } = get();
      if (!adapter) throw new Error("No storage adapter.");
      await adapter.saveBoard(board);
      set({ board });
    },

    addBoardNode: async (node: FlowNode) => {
      const { board } = get();
      if (!board) return;
      const next: Board = { ...board, nodes: [...board.nodes, node] };
      await get().saveBoard(next);
    },

    updateBoardNode: async (node: FlowNode) => {
      const { board } = get();
      if (!board) return;
      const next: Board = {
        ...board,
        nodes: board.nodes.map((n) => (n.id === node.id ? node : n)),
      };
      await get().saveBoard(next);
    },

    deleteBoardNode: async (id: string) => {
      const { board } = get();
      if (!board) return;
      const next: Board = {
        ...board,
        nodes: board.nodes.filter((n) => n.id !== id),
        edges: board.edges.filter((e) => e.source !== id && e.target !== id),
      };
      await get().saveBoard(next);
    },

    addBoardEdge: async (edge: FlowEdge) => {
      const { board } = get();
      if (!board) return;
      const next: Board = { ...board, edges: [...board.edges, edge] };
      await get().saveBoard(next);
    },

    deleteBoardEdge: async (id: string) => {
      const { board } = get();
      if (!board) return;
      const next: Board = {
        ...board,
        edges: board.edges.filter((e) => e.id !== id),
      };
      await get().saveBoard(next);
    },
  };
});
