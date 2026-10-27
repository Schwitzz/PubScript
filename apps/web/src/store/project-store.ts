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

interface ProjectStore {
  // --- state ---
  adapter: StorageAdapter | null;
  project: ProjectMeta | null;
  chapters: Chapter[];
  activeChapterId: string | null;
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
  /** Switch the active chapter, flushing any pending edits first. */
  selectChapter: (id: string) => Promise<void>;
  /** Queue a debounced save of a chapter document. */
  scheduleSave: (ref: DocumentRef) => void;
  /** Flush any pending save immediately (beforeunload / chapter switch). */
  flushAutosave: () => void;

  // --- entity actions ---
  /** Load all entities for the active project, optionally filtered by kind. */
  loadEntities: (kind?: string) => Promise<void>;
  /** Create a new entity of the given kind ("character" | "world" | "note"). */
  createEntity: (kind: string) => Promise<Entity>;
  /** Persist an updated entity. */
  updateEntity: (entity: Entity) => Promise<void>;
  /** Delete an entity by id. */
  deleteEntity: (id: string) => Promise<void>;

  // --- whiteboard actions (Chunk #5) ---
  /** Load the story whiteboard for the active project. */
  loadBoard: () => Promise<void>;
  /** Persist the full board (nodes + edges). */
  saveBoard: (board: Board) => Promise<void>;
  /** Add a node to the board. */
  addBoardNode: (node: FlowNode) => Promise<void>;
  /** Update a node on the board. */
  updateBoardNode: (node: FlowNode) => Promise<void>;
  /** Delete a node from the board. */
  deleteBoardNode: (id: string) => Promise<void>;
  /** Add an edge to the board. */
  addBoardEdge: (edge: FlowEdge) => Promise<void>;
  /** Delete an edge from the board. */
  deleteBoardEdge: (id: string) => Promise<void>;

  // --- plot beat actions (Chunk #5) ---
  /** Load all plot beats for the active project. */
  loadPlotBeats: () => Promise<void>;
  /** Persist an updated plot beat. */
  savePlotBeat: (beat: PlotBeat) => Promise<void>;
  /** Delete a plot beat. */
  deletePlotBeat: (id: string) => Promise<void>;
  /** Reorder plot beats within acts. */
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
  // world
  return { id, projectId, kind: "location", name: "", fields: {} };
}

export const useProjectStore = create<ProjectStore>((set, get) => {
  let autosave: ReturnType<typeof createAutosave> | null = null;

  return {
    adapter: null,
    project: null,
    chapters: [],
    activeChapterId: null,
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
        const project = projects[0]!;
        const books = await adapter.listBooks(project.id);
        const book = books[0];
        const chapters = book ? await adapter.listChapters(book.id) : [];

        autosave = createAutosave(adapter);
        autosave.onStatus((status) => set({ autosave: status }));

        const activeChapterId = chapters.length > 0 ? chapters[0]!.id : null;
        set({ adapter, project, chapters, activeChapterId, status: "ready" });

        // Load entities for the entity engine.
        await get().loadEntities();

        // Load plot beats for the plot board + timeline.
        await get().loadPlotBeats();

        // Load the story whiteboard.
        await get().loadBoard();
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
      // Load the persisted story board for the project. Both adapters now
      // support getBoard; fall back to a blank board when none exists.
      const board = await adapter.getBoard(project.id);
      set({
        board: board ?? { id: "board-story", projectId: project.id, nodes: [], edges: [] },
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
