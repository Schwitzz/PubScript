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
  createServerClient,
  type AutosaveState,
  type Board,
  type Chapter,
  type Character,
  type DocumentRef,
  type Entity,
  type FlowNode,
  type FlowEdge,
  type Note,
  type PlotBeat,
  type ProjectMeta,
  type StorageAdapter,
  type WorldItem,
  type WorldItemKind,
} from "@pubscript/core";
import type { ImportedManuscript } from "@pubscript/exporters";
import {
  cleanSuggestionNeedle,
  findAnchoredSpan,
} from "../features/ai/text-match.js";

export interface PendingSuggestionPinInput {
  id: string;
  chapterId?: string | undefined;
  originalText?: string | undefined;
  lineNumber?: number | undefined;
  prefixContext?: string | undefined;
  suffixContext?: string | undefined;
}
import type { SurfaceSuggestion } from "../features/ai/auto-entity.js";
import { storageLocal } from "@pubscript/core/local";
import { createUlid } from "@pubscript/core";
import { create } from "zustand";
import { getStoredToken } from "../api.js";
import { useSettings } from "./settings.js";
import { seedDemoProject } from "./seed.js";
import { PLOT_TEMPLATES } from "../features/plot/templates.js";

const ACTIVE_PROJECT_KEY = "pubscript.activeProjectId";

export interface ProjectSummaryStats {
  wordCount: number;
  chapterCount: number;
}

export interface AutosaveRevision {
  id: string;
  chapterId: string;
  chapterTitle: string;
  rev: number;
  wordCount: number;
  savedAt: string;
  label: string;
  doc: Chapter["doc"];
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
  highlightedText: string | null;
  highlightedChapterId: string | null;
  highlightedSuggestionId: string | null;
  pendingSuggestionPins: PendingSuggestionPinInput[];
  highlightSeq: number;
  docExternalRev: number;
  status: "idle" | "loading" | "ready";
  error: string | null;
  autosave: AutosaveState;
  revisionsByChapter: Record<string, AutosaveRevision[]>;

  // --- entities (Chunk #4) ---
  entities: Entity[];
  entitiesLoaded: boolean;

  // --- plot beats (Chunk #5) ---
  plotBeats: PlotBeat[];
  plotBeatsLoaded: boolean;

  // --- whiteboard (Chunk #5) ---
  board: Board | null;
  boardLoaded: boolean;

  // --- Auto-Entity surface suggestions ---
  surfaceSuggestions: SurfaceSuggestion[];

  // --- actions ---
  /** Load the project (seed a demo if empty) and restore the most recently viewed chapter. */
  init: (opts?: { force?: boolean }) => Promise<void>;
  /** Refresh the project list and per-project stats. */
  loadProjects: () => Promise<void>;
  /** Open a project by id and load its chapters, entities, beats, and board. */
  openProject: (id: string) => Promise<void>;
  /** Create a new project with optional structural template and chapter skeleton. */
  createProjectWithScaffold: (opts: CreateProjectScaffoldOptions) => Promise<ProjectMeta>;
  /** Import a parsed manuscript as either a new project or chapters in the active project. */
  importManuscript: (
    parsed: ImportedManuscript,
    opts: { mode: "new-project" | "append-chapters"; title?: string },
  ) => Promise<void>;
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
  /** Manually save the active (or specified) chapter immediately (used when autosave is off or on Ctrl+S). */
  saveChapterNow: (chapterId?: string) => Promise<void>;
  /** Save a copy of the active chapter under a new chapter title or as a new project. */
  saveChapterAs: (newTitle: string, asNewProject?: boolean) => Promise<void>;
  /** Flush any pending save immediately (beforeunload / chapter switch). */
  flushAutosave: () => void;
  /** Highlight a 1-based line number on the writing surface (or null to clear). */
  setHighlightedLine: (line: number | null) => void;
  /** Highlight a specific verbatim text span on the writing surface (or null to clear). */
  setHighlightedText: (text: string | null) => void;
  /** Atomically set highlighted text span, optional line hint, chapter scope, and suggestion id. */
  setHighlightTarget: (
    text: string | null,
    line: number | null,
    opts?: { chapterId?: string | null; suggestionId?: string | null },
  ) => void;
  /** Sync the active session's pending suggestions so WritingView can pin them live in ProseMirror. */
  setPendingSuggestionPins: (pins: PendingSuggestionPinInput[]) => void;
  /** Register WritingView's live ProseMirror pin applier so Accept uses tracked (from, to) ranges. */
  registerLivePinApplier: (
    applier: ((suggestionId: string, chapterId: string | undefined, newText: string) => boolean) | null,
  ) => void;
  /** Apply a surgical text-anchored AI suggestion edit in the active chapter. */
  applyLineEdit: (opts: {
    suggestionId?: string;
    chapterId?: string;
    lineNumber?: number;
    originalText?: string;
    prefixContext?: string;
    suffixContext?: string;
    newText: string;
  }) => Promise<boolean>;
  /** Restore a specific autosave revision for a chapter. */
  restoreRevision: (chapterId: string, revisionId: string) => Promise<boolean>;

  // --- entity actions ---
  loadEntities: (kind?: string) => Promise<void>;
  createEntity: (kind: string) => Promise<Entity>;
  updateEntity: (entity: Entity) => Promise<void>;
  deleteEntity: (id: string) => Promise<void>;
  upsertCharacterFromAI: (patch: {
    name: string;
    role?: string;
    status?: string;
    bio?: string;
    appearance?: string;
    voice?: string;
    arc?: string;
    tags?: string[];
  }) => Promise<{ action: "created" | "updated" | "unchanged"; character: Character } | null>;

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

  // --- Auto-Entity surface suggestion actions ---
  addSurfaceSuggestions: (items: SurfaceSuggestion[]) => number;
  acceptSurfaceSuggestion: (id: string) => Promise<boolean>;
  mergeSurfaceSuggestion: (suggestionId: string, targetId: string) => Promise<boolean>;
  denySurfaceSuggestion: (id: string) => void;
  moveSurfaceSuggestionToNotes: (id: string) => Promise<boolean>;
}

function activeChapterStorageKey(projectId: string): string {
  return `pubscript.active-chapter.v1.${projectId}`;
}

function loadLastActiveChapter(projectId: string): string | null {
  try {
    return localStorage.getItem(activeChapterStorageKey(projectId));
  } catch {
    return null;
  }
}

function saveLastActiveChapter(projectId: string | undefined, chapterId: string | null): void {
  if (!projectId) return;
  try {
    if (chapterId) {
      localStorage.setItem(activeChapterStorageKey(projectId), chapterId);
    } else {
      localStorage.removeItem(activeChapterStorageKey(projectId));
    }
  } catch {
    /* ignore quota / privacy errors */
  }
}

function resolveRestoredChapterId(
  projectId: string,
  chapters: Chapter[],
  currentActiveId?: string | null,
): string | null {
  if (chapters.length === 0) return null;
  if (currentActiveId && chapters.some((c) => c.id === currentActiveId)) {
    return currentActiveId;
  }
  const saved = loadLastActiveChapter(projectId);
  if (saved && chapters.some((c) => c.id === saved)) {
    return saved;
  }
  return chapters[0]!.id;
}

function surfaceSuggestionsStorageKey(projectId: string): string {
  return `pubscript.surface-suggestions.v1.${projectId}`;
}

function loadSurfaceSuggestions(projectId: string): SurfaceSuggestion[] {
  try {
    const raw = localStorage.getItem(surfaceSuggestionsStorageKey(projectId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SurfaceSuggestion[]) : [];
  } catch {
    return [];
  }
}

function persistSurfaceSuggestions(projectId: string | undefined, list: SurfaceSuggestion[]): void {
  if (!projectId) return;
  try {
    localStorage.setItem(surfaceSuggestionsStorageKey(projectId), JSON.stringify(list));
  } catch {
    /* ignore storage quota */
  }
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
  let livePinApplier:
    | ((suggestionId: string, chapterId: string | undefined, newText: string) => boolean)
    | null = null;
  const REVISIONS_KEY_PREFIX = "pubscript.revisions.v1.";
  const MAX_REVISIONS_PER_CHAPTER = 25;
  let lastScheduledChapterId: string | null = null;
  let wasAutosaveSaving = false;

  function persistProjectRevisions(
    projectId: string,
    revisionsByChapter: Record<string, AutosaveRevision[]>,
  ): void {
    try {
      localStorage.setItem(
        `${REVISIONS_KEY_PREFIX}${projectId}`,
        JSON.stringify(revisionsByChapter),
      );
    } catch {
      /* ignore quota errors */
    }
  }

  function loadProjectRevisions(
    projectId: string,
    chapters: Chapter[],
  ): Record<string, AutosaveRevision[]> {
    let stored: Record<string, AutosaveRevision[]> = {};
    try {
      const raw = localStorage.getItem(`${REVISIONS_KEY_PREFIX}${projectId}`);
      if (raw) {
        stored = JSON.parse(raw) as Record<string, AutosaveRevision[]>;
      }
    } catch {
      /* ignore */
    }
    const next: Record<string, AutosaveRevision[]> = { ...stored };
    let mutated = false;
    for (const ch of chapters) {
      const list = next[ch.id];
      if (!Array.isArray(list) || list.length === 0) {
        next[ch.id] = [
          {
            id: createUlid(),
            chapterId: ch.id,
            chapterTitle: ch.title,
            rev: ch.rev || 1,
            wordCount: countDocWords(ch.doc),
            savedAt: ch.meta?.updatedAt || new Date().toISOString(),
            label: "Baseline",
            doc: JSON.parse(JSON.stringify(ch.doc)) as Chapter["doc"],
          },
        ];
        mutated = true;
      }
    }
    if (mutated) {
      persistProjectRevisions(projectId, next);
    }
    return next;
  }

  function recordChapterRevision(
    projectId: string,
    currentMap: Record<string, AutosaveRevision[]>,
    chapter: { id: string; title: string; doc: Chapter["doc"]; rev?: number },
    label: string,
  ): { nextMap: Record<string, AutosaveRevision[]>; nextRev: number } {
    const existing = currentMap[chapter.id] ?? [];
    const highestRev = existing.reduce((max, r) => Math.max(max, r.rev), chapter.rev ?? 0);
    const nextRev = highestRev + 1;
    const entry: AutosaveRevision = {
      id: createUlid(),
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      rev: nextRev,
      wordCount: countDocWords(chapter.doc),
      savedAt: new Date().toISOString(),
      label,
      doc: JSON.parse(JSON.stringify(chapter.doc)) as Chapter["doc"],
    };
    const nextList = [entry, ...existing].slice(0, MAX_REVISIONS_PER_CHAPTER);
    const nextMap = { ...currentMap, [chapter.id]: nextList };
    persistProjectRevisions(projectId, nextMap);
    return { nextMap, nextRev };
  }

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

  async function migrateLocalToHostIfEmpty(serverAdapter: StorageAdapter): Promise<ProjectMeta[]> {
    let hostProjects = await serverAdapter.listProjects();
    if (hostProjects.length > 0) return hostProjects;

    try {
      const localProjects = await storageLocal.listProjects();
      if (localProjects.length > 0) {
        for (const lp of localProjects) {
          const created = await serverAdapter.createProject({
            title: lp.title,
            cover: lp.cover,
          });
          const localBooks = await storageLocal.listBooks(lp.id);
          for (const lb of localBooks) {
            const createdBook = await serverAdapter.createBook({
              projectId: created.id,
              title: lb.title,
            });
            const localChapters = await storageLocal.listChapters(lb.id);
            for (const lch of localChapters) {
              await serverAdapter.saveDocument({
                id: lch.id,
                projectId: created.id,
                bookId: createdBook.id,
                title: lch.title,
                doc: lch.doc,
                rev: Math.max(0, (lch.rev ?? 1) - 1),
              });
            }
          }
          const localEntities = await storageLocal.listEntities(lp.id);
          for (const le of localEntities) {
            await serverAdapter.saveEntity({ ...le, projectId: created.id });
          }
          const localBeats = await storageLocal.listPlotBeats(lp.id);
          for (const lbeat of localBeats) {
            await serverAdapter.savePlotBeat({ ...lbeat, projectId: created.id });
          }
          const localBoard = await storageLocal.getBoard(lp.id);
          if (localBoard) {
            await serverAdapter.saveBoard({ ...localBoard, projectId: created.id });
          }
        }
        hostProjects = await serverAdapter.listProjects();
      }
    } catch {
      /* ignore local migration errors */
    }
    return hostProjects;
  }

  async function resolveHostOrLocalAdapter(): Promise<{
    adapter: StorageAdapter;
    projects: ProjectMeta[];
  }> {
    const { serverEnabled, keepFilesOnHost } = useSettings.getState();
    if (serverEnabled && keepFilesOnHost) {
      try {
        const serverAdapter = createServerClient({
          baseUrl: "",
          getToken: () => getStoredToken(),
        });
        const projects = await migrateLocalToHostIfEmpty(serverAdapter);
        return { adapter: serverAdapter, projects };
      } catch {
        /* Host server unreachable or unauthenticated (e.g. unit test environment) */
      }
    }
    const projects = await storageLocal.listProjects();
    return { adapter: storageLocal, projects };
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
    highlightedText: null,
    highlightedChapterId: null,
    highlightedSuggestionId: null,
    pendingSuggestionPins: [],
    highlightSeq: 0,
    docExternalRev: 0,
    status: "idle",
    error: null,
    autosave: { dirty: false, saving: false, lastSavedAt: null, status: "saved" },
    revisionsByChapter: {},
    entities: [],
    entitiesLoaded: false,
    plotBeats: [],
    plotBeatsLoaded: false,
    board: null,
    boardLoaded: false,
    surfaceSuggestions: [],

    init: async (opts) => {
      const existing = get();
      if (
        !opts?.force &&
        existing.status === "ready" &&
        existing.project &&
        existing.adapter
      ) {
        return;
      }
      set({ status: "loading", error: null });
      try {
        const resolved = await resolveHostOrLocalAdapter();
        const adapter = resolved.adapter;
        let projects = resolved.projects;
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

        let books = await adapter.listBooks(project.id);
        let book = books[0];
        if (!book) {
          book = await adapter.createBook({ projectId: project.id, title: "Book One" });
          books = [book];
        }
        const chapters = await adapter.listChapters(book.id);

        autosave = createAutosave(adapter);
        autosave.onStatus((status) => {
          const completedSave = wasAutosaveSaving && !status.saving && status.status === "saved";
          wasAutosaveSaving = status.saving;
          if (completedSave) {
            const st = get();
            const chId = lastScheduledChapterId ?? st.activeChapterId;
            const targetCh = st.chapters.find((c) => c.id === chId);
            if (st.project && targetCh) {
              const { nextMap, nextRev } = recordChapterRevision(
                st.project.id,
                st.revisionsByChapter,
                targetCh,
                "Autosave",
              );
              set({
                autosave: status,
                revisionsByChapter: nextMap,
                chapters: st.chapters.map((c) =>
                  c.id === targetCh.id ? { ...c, rev: nextRev } : c,
                ),
              });
              return;
            }
          }
          set({ autosave: status });
        });

        const activeChapterId = resolveRestoredChapterId(
          project.id,
          chapters,
          get().project?.id === project.id ? get().activeChapterId : null,
        );
        saveLastActiveChapter(project.id, activeChapterId);
        const projectStats = await computeAllProjectStats(adapter, projects);
        const revisionsByChapter = loadProjectRevisions(project.id, chapters);

        set({
          adapter,
          projects,
          projectStats,
          project,
          activeBookId: book?.id ?? null,
          chapters,
          activeChapterId,
          revisionsByChapter,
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
      const activeChapterId = resolveRestoredChapterId(
        target.id,
        chapters,
        get().project?.id === target.id ? get().activeChapterId : null,
      );
      saveLastActiveChapter(target.id, activeChapterId);
      const projectStats = await computeAllProjectStats(adapter, projects);
      const revisionsByChapter = loadProjectRevisions(target.id, chapters);
      const surfaceSuggestions = loadSurfaceSuggestions(target.id);

      set({
        adapter,
        projects,
        projectStats,
        project: target,
        activeBookId: book.id,
        chapters,
        activeChapterId,
        revisionsByChapter,
        surfaceSuggestions,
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

    importManuscript: async (parsed, opts) => {
      if (autosave) {
        await autosave.flush();
      }
      const adapter = get().adapter ?? storageLocal;

      if (opts.mode === "append-chapters" && get().project) {
        const project = get().project!;
        let bookId = get().activeBookId;
        if (!bookId) {
          const books = await adapter.listBooks(project.id);
          bookId =
            books[0]?.id ??
            (await adapter.createBook({ projectId: project.id, title: "Book One" })).id;
        }
        let firstNewChapterId: string | null = null;
        for (const ch of parsed.chapters) {
          const cid = createUlid();
          if (!firstNewChapterId) firstNewChapterId = cid;
          await adapter.saveDocument({
            id: cid,
            projectId: project.id,
            bookId,
            title: ch.title || "Imported Chapter",
            doc: ch.doc,
            rev: 0,
          });
        }
        const updatedChapters = await adapter.listChapters(bookId);
        const projectStats = await computeAllProjectStats(adapter, get().projects);
        const revisionsByChapter = loadProjectRevisions(project.id, updatedChapters);
        set({
          activeBookId: bookId,
          chapters: updatedChapters,
          activeChapterId: firstNewChapterId ?? get().activeChapterId,
          projectStats,
          revisionsByChapter,
          docExternalRev: get().docExternalRev + 1,
        });
        return;
      }

      // Create a new project from the imported manuscript
      const projectTitle = opts.title?.trim() || parsed.title || "Imported Manuscript";
      const created = await adapter.createProject({
        title: projectTitle,
        cover: { color: "#7c8bf5" },
      });
      const book = await adapter.createBook({
        projectId: created.id,
        title: "Book One",
      });

      for (const ch of parsed.chapters) {
        await adapter.saveDocument({
          id: createUlid(),
          projectId: created.id,
          bookId: book.id,
          title: ch.title || "Chapter 1",
          doc: ch.doc,
          rev: 0,
        });
      }

      if (parsed.entities && parsed.entities.length > 0) {
        for (const ent of parsed.entities) {
          await adapter.saveEntity({ ...ent, id: createUlid(), projectId: created.id });
        }
      }
      if (parsed.plotBeats && parsed.plotBeats.length > 0) {
        for (const beat of parsed.plotBeats) {
          await adapter.savePlotBeat({ ...beat, id: createUlid(), projectId: created.id });
        }
      }
      if (parsed.board) {
        await adapter.saveBoard({
          ...parsed.board,
          id: `board-${created.id}`,
          projectId: created.id,
        });
      } else {
        await adapter.saveBoard({
          id: `board-${created.id}`,
          projectId: created.id,
          nodes: [
            {
              id: createUlid(),
              type: "note",
              position: { x: 120, y: 120 },
              data: {
                title: projectTitle,
                text: projectTitle,
                body: `Imported from ${parsed.formatLabel} (${parsed.totalWords.toLocaleString()} words)`,
              },
            },
          ],
          edges: [],
        });
      }

      await get().openProject(created.id);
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
      saveLastActiveChapter(get().project?.id, id);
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
      saveLastActiveChapter(project.id, id);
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
      saveLastActiveChapter(get().project?.id, nextActive);
      set({ chapters: nextChapters, activeChapterId: nextActive });
    },

    scheduleSave: (ref) => {
      lastScheduledChapterId = ref.id;
      const autoSaveEnabled = useSettings.getState().autoSave;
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
        return {
          chapters: nextChapters,
          projectStats: nextStats,
          ...(!autoSaveEnabled
            ? {
                autosave: {
                  ...state.autosave,
                  dirty: true,
                  saving: false,
                  status: "unsaved" as const,
                },
              }
            : {}),
        };
      });
      if (autoSaveEnabled && autosave) {
        autosave.save(ref);
      }
    },

    saveChapterNow: async (chapterId) => {
      const st = get();
      const adapter = st.adapter ?? storageLocal;
      if (!st.project) return;
      const targetId = chapterId ?? st.activeChapterId;
      const targetCh = st.chapters.find((c) => c.id === targetId) ?? st.chapters[0];
      if (!targetCh) return;

      set({
        autosave: {
          ...st.autosave,
          dirty: true,
          saving: true,
          status: "saving",
        },
      });

      if (autosave) {
        await autosave.flush();
      }
      await adapter.saveDocument({
        id: targetCh.id,
        projectId: st.project.id,
        bookId: targetCh.bookId,
        title: targetCh.title,
        doc: targetCh.doc,
        rev: targetCh.rev,
      });
      const { nextMap, nextRev } = recordChapterRevision(
        st.project.id,
        st.revisionsByChapter,
        targetCh,
        "Manual save",
      );
      set({
        revisionsByChapter: nextMap,
        chapters: st.chapters.map((c) => (c.id === targetCh.id ? { ...c, rev: nextRev } : c)),
        autosave: {
          dirty: false,
          saving: false,
          lastSavedAt: new Date().toISOString(),
          status: "saved",
        },
      });
    },

    saveChapterAs: async (newTitle, asNewProject = false) => {
      const st = get();
      const adapter = st.adapter ?? storageLocal;
      if (!st.project) return;
      const targetCh =
        st.chapters.find((c) => c.id === st.activeChapterId) ?? st.chapters[0];
      if (!targetCh) return;

      const cleanTitle = newTitle.trim() || `${targetCh.title} (Copy)`;
      const clonedDoc = JSON.parse(JSON.stringify(targetCh.doc)) as typeof targetCh.doc;

      if (asNewProject) {
        const createdProj = await adapter.createProject({
          title: cleanTitle,
          cover: st.project.cover ?? { color: "#7c8bf5" },
        });
        const newBook = await adapter.createBook({
          projectId: createdProj.id,
          title: "Book One",
        });
        for (const ch of st.chapters) {
          const chDoc =
            ch.id === targetCh.id
              ? clonedDoc
              : (JSON.parse(JSON.stringify(ch.doc)) as typeof targetCh.doc);
          await adapter.saveDocument({
            id: createUlid(),
            projectId: createdProj.id,
            bookId: newBook.id,
            title: ch.title,
            doc: chDoc,
            rev: 0,
          });
        }
        await get().openProject(createdProj.id);
        return;
      }

      let bookId = st.activeBookId ?? targetCh.bookId;
      if (!bookId) {
        const books = await adapter.listBooks(st.project.id);
        bookId =
          books[0]?.id ??
          (await adapter.createBook({ projectId: st.project.id, title: "Book One" })).id;
      }
      const newChapterId = createUlid();
      await adapter.saveDocument({
        id: newChapterId,
        projectId: st.project.id,
        bookId,
        title: cleanTitle,
        doc: clonedDoc,
        rev: 0,
      });
      const updatedChapters = await adapter.listChapters(bookId);
      set({
        activeBookId: bookId,
        chapters: updatedChapters,
        activeChapterId: newChapterId,
        autosave: {
          dirty: false,
          saving: false,
          lastSavedAt: new Date().toISOString(),
          status: "saved",
        },
      });
    },

    flushAutosave: () => {
      if (autosave) {
        void autosave.flush();
      }
    },

    setHighlightedLine: (line) => {
      set((state) => ({
        highlightedLine: line,
        ...(line === null
          ? { highlightedText: null, highlightedChapterId: null, highlightedSuggestionId: null }
          : {}),
        highlightSeq: state.highlightSeq + 1,
      }));
    },

    setHighlightedText: (text) => {
      set((state) => ({
        highlightedText: text && text.trim() ? text.trim() : null,
        ...(text === null
          ? { highlightedLine: null, highlightedChapterId: null, highlightedSuggestionId: null }
          : {}),
        highlightSeq: state.highlightSeq + 1,
      }));
    },

    setHighlightTarget: (text, line, opts) => {
      const clean = text && text.trim() ? text.trim() : null;
      const validLine = typeof line === "number" && Number.isFinite(line) && line >= 1 ? line : null;
      const chapterId =
        opts && "chapterId" in opts ? (opts.chapterId ?? null) : clean || validLine ? get().activeChapterId : null;
      const suggestionId = opts && "suggestionId" in opts ? (opts.suggestionId ?? null) : null;
      set((state) => ({
        highlightedText: clean,
        highlightedLine: validLine,
        highlightedChapterId: chapterId,
        highlightedSuggestionId: suggestionId,
        highlightSeq: state.highlightSeq + 1,
      }));
    },

    setPendingSuggestionPins: (pins) => {
      set({ pendingSuggestionPins: pins });
    },

    registerLivePinApplier: (applier) => {
      livePinApplier = applier;
    },

    applyLineEdit: async ({
      suggestionId,
      chapterId,
      lineNumber,
      originalText,
      prefixContext,
      suffixContext,
      newText,
    }) => {
      const replacement = newText.trim();
      if (!replacement) return false;

      // 0. If WritingView has a live ProseMirror-mapped pin for this suggestion on
      //    the target chapter, apply the edit directly through that live range so
      //    manual typing before/after/inside the span never breaks Accept!
      if (suggestionId && livePinApplier) {
        const appliedLive = livePinApplier(suggestionId, chapterId, replacement);
        if (appliedLive) {
          await get().saveChapterNow(chapterId);
          return true;
        }
      }

      // Flush any pending debounced autosave first so a queued keystroke save
      // cannot overwrite the accepted AI edit after it persists.
      if (autosave) {
        await autosave.flush();
      }
      const { adapter, project, chapters, activeChapterId } = get();
      if (!adapter || !project) return false;
      const targetId = chapterId ?? activeChapterId ?? chapters[0]?.id;
      const targetChapter = chapters.find((c) => c.id === targetId);
      if (!targetChapter) return false;

      const rawBlocks = Array.isArray(targetChapter.doc.content)
        ? targetChapter.doc.content
        : [];
      if (rawBlocks.length === 0) return false;

      const cloneNode = (n: Record<string, unknown>): Record<string, unknown> => ({
        ...n,
        ...(Array.isArray(n.content)
          ? { content: (n.content as Record<string, unknown>[]).map(cloneNode) }
          : {}),
      });

      const blocks = rawBlocks.map((b) => cloneNode(b as unknown as Record<string, unknown>));

      const extractBlockText = (b: Record<string, unknown>): string => {
        const parts: string[] = [];
        const walk = (n: Record<string, unknown>) => {
          if (typeof n.text === "string") parts.push(n.text);
          else if (n.type === "hardBreak") parts.push(" ");
          if (Array.isArray(n.content)) {
            for (const c of n.content) {
              if (c && typeof c === "object") walk(c as Record<string, unknown>);
            }
          }
        };
        walk(b);
        return parts.join("");
      };

      const needle = cleanSuggestionNeedle(originalText ?? "");
      const anchors = { prefixContext, suffixContext };

      let matchedBlockIndex = -1;

      if (needle || prefixContext || suffixContext) {
        // 1. Try surgical in-node replacement inside a single inline text node so
        //    marks (bold/italic) and sibling nodes (mentions/footnotes) stay intact.
        const replaceInsideTextNode = (node: Record<string, unknown>): boolean => {
          if (typeof node.text === "string") {
            const match = findAnchoredSpan(node.text, needle, anchors);
            if (match) {
              node.text =
                node.text.slice(0, match.index) +
                replacement +
                node.text.slice(match.index + match.length);
              return true;
            }
          }
          if (Array.isArray(node.content)) {
            for (const child of node.content) {
              if (child && typeof child === "object" && replaceInsideTextNode(child as Record<string, unknown>)) {
                return true;
              }
            }
          }
          return false;
        };

        // Prefer the block near lineNumber if provided, otherwise search all blocks
        const candidateOrder = blocks.map((_, i) => i);
        if (lineNumber != null && lineNumber >= 1 && lineNumber <= blocks.length) {
          const preferred = lineNumber - 1;
          candidateOrder.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
        }

        for (const idx of candidateOrder) {
          if (replaceInsideTextNode(blocks[idx]!)) {
            matchedBlockIndex = idx;
            break;
          }
        }

        // 2. Fallback: if the needle spans across multiple inline nodes in a block,
        //    replace ONLY the matched span within that block's full text (never the whole block!).
        if (matchedBlockIndex === -1) {
          for (const idx of candidateOrder) {
            const block = blocks[idx]!;
            const fullText = extractBlockText(block);
            const match = findAnchoredSpan(fullText, needle, anchors);
            if (match) {
              const updatedFullText =
                fullText.slice(0, match.index) +
                replacement +
                fullText.slice(match.index + match.length);
              const safeType =
                block.type === "heading" ||
                block.type === "codeBlock" ||
                block.type === "blockquote"
                  ? (block.type as string)
                  : "paragraph";
              blocks[idx] =
                safeType === "blockquote"
                  ? {
                      type: "blockquote",
                      content: updatedFullText.trim()
                        ? [{ type: "paragraph", content: [{ type: "text", text: updatedFullText }] }]
                        : [],
                    }
                  : {
                      type: safeType,
                      ...(block.attrs && typeof block.attrs === "object"
                        ? { attrs: block.attrs as Record<string, unknown> }
                        : {}),
                      ...(updatedFullText.trim()
                        ? { content: [{ type: "text", text: updatedFullText }] }
                        : {}),
                    };
              matchedBlockIndex = idx;
              break;
            }
          }
        }

        // 3. SAFETY: If originalText was specified and does not exist anywhere in the
        //    chapter, NEVER overwrite a whole line or default to block 0!
        if (matchedBlockIndex === -1) {
          return false;
        }
      } else if (lineNumber != null && lineNumber >= 1 && lineNumber <= blocks.length) {
        // Legacy fallback only when no originalText anchor was provided at all:
        // map 1-based non-empty line index to the corresponding non-empty block.
        const nonEmptyIndices = blocks
          .map((b, idx) => ({ idx, text: extractBlockText(b).trim() }))
          .filter((x) => x.text.length > 0);
        const mapped = nonEmptyIndices[lineNumber - 1]?.idx ?? lineNumber - 1;
        const oldBlock = blocks[mapped]!;
        const safeType =
          oldBlock.type === "heading" || oldBlock.type === "codeBlock"
            ? (oldBlock.type as string)
            : "paragraph";
        blocks[mapped] = {
          type: safeType,
          ...(oldBlock.attrs && typeof oldBlock.attrs === "object"
            ? { attrs: oldBlock.attrs as Record<string, unknown> }
            : {}),
          content: [{ type: "text", text: replacement }],
        };
        matchedBlockIndex = mapped;
      } else {
        return false;
      }

      const nextDoc = {
        ...targetChapter.doc,
        content: blocks as unknown as typeof targetChapter.doc.content,
      };

      await adapter.saveDocument({
        id: targetChapter.id,
        projectId: project.id,
        bookId: targetChapter.bookId,
        title: targetChapter.title,
        doc: nextDoc,
        rev: targetChapter.rev,
      });

      set((state) => {
        const { nextMap, nextRev } = state.project
          ? recordChapterRevision(
              state.project.id,
              state.revisionsByChapter,
              { id: targetChapter.id, title: targetChapter.title, doc: nextDoc, rev: targetChapter.rev },
              "AI Edit",
            )
          : { nextMap: state.revisionsByChapter, nextRev: targetChapter.rev + 1 };
        return {
          activeChapterId: targetChapter.id,
          highlightedLine: matchedBlockIndex + 1,
          highlightedText: replacement,
          highlightSeq: state.highlightSeq + 1,
          docExternalRev: state.docExternalRev + 1,
          revisionsByChapter: nextMap,
          chapters: state.chapters.map((c) =>
            c.id === targetChapter.id ? { ...c, doc: nextDoc, rev: nextRev } : c,
          ),
        };
      });
      return true;
    },

    restoreRevision: async (chapterId, revisionId) => {
      const { adapter, project, chapters, revisionsByChapter } = get();
      if (!adapter || !project) return false;
      const targetChapter = chapters.find((c) => c.id === chapterId);
      if (!targetChapter) return false;
      const revList = revisionsByChapter[chapterId] ?? [];
      const targetRev = revList.find((r) => r.id === revisionId);
      if (!targetRev) return false;

      const restoredDoc = JSON.parse(JSON.stringify(targetRev.doc)) as Chapter["doc"];
      const { nextMap, nextRev } = recordChapterRevision(
        project.id,
        revisionsByChapter,
        {
          id: targetChapter.id,
          title: targetChapter.title,
          doc: restoredDoc,
          rev: targetChapter.rev,
        },
        `Restored rev #${targetRev.rev}`,
      );

      await adapter.saveDocument({
        id: targetChapter.id,
        projectId: project.id,
        bookId: targetChapter.bookId,
        title: targetChapter.title,
        doc: restoredDoc,
        rev: nextRev,
      });

      set((state) => ({
        activeChapterId: targetChapter.id,
        highlightedLine: null,
        highlightedText: null,
        docExternalRev: state.docExternalRev + 1,
        revisionsByChapter: nextMap,
        chapters: state.chapters.map((c) =>
          c.id === targetChapter.id ? { ...c, doc: restoredDoc, rev: nextRev } : c,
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

    upsertCharacterFromAI: async (patch) => {
      const { adapter, project, entities } = get();
      if (!adapter || !project) return null;
      const cleanName = patch.name.trim();
      if (!cleanName) return null;

      const isChar = (e: Entity): e is Character =>
        !("fields" in e) && !("body" in e) && "role" in e;

      const existing = entities.find(
        (e): e is Character =>
          isChar(e) && e.name.trim().toLowerCase() === cleanName.toLowerCase(),
      );

      const mergeField = (prev: string, incoming?: string): string => {
        const next = (incoming ?? "").trim();
        if (!next) return prev;
        const cur = prev.trim();
        if (!cur) return next;
        if (cur.toLowerCase().includes(next.toLowerCase())) return cur;
        return `${cur}\n${next}`;
      };

      const validRoles = new Set(["protagonist", "antagonist", "supporting", "minor", "narrator"]);
      const validStatuses = new Set(["active", "inactive", "dead", "unseen"]);

      if (!existing) {
        const base = emptyEntity("character", project.id) as Character;
        const created: Character = {
          ...base,
          name: cleanName,
          role:
            patch.role && validRoles.has(patch.role.toLowerCase())
              ? patch.role.toLowerCase()
              : "supporting",
          status:
            patch.status && validStatuses.has(patch.status.toLowerCase())
              ? patch.status.toLowerCase()
              : "active",
          bio: (patch.bio ?? "").trim(),
          appearance: (patch.appearance ?? "").trim(),
          voice: (patch.voice ?? "").trim(),
          arc: (patch.arc ?? "").trim(),
          tags: Array.from(
            new Set((patch.tags ?? []).map((t) => t.trim()).filter(Boolean)),
          ),
        };
        await adapter.saveEntity(created);
        set((state) => ({ entities: [...state.entities, created] }));
        return { action: "created", character: created };
      }

      const nextBio = mergeField(existing.bio, patch.bio);
      const nextAppearance = mergeField(existing.appearance, patch.appearance);
      const nextVoice = mergeField(existing.voice, patch.voice);
      const nextArc = mergeField(existing.arc, patch.arc);
      const nextRole =
        (!existing.role || existing.role === "supporting" || existing.role === "minor") &&
        patch.role &&
        validRoles.has(patch.role.toLowerCase())
          ? patch.role.toLowerCase()
          : existing.role;
      const nextStatus =
        patch.status && validStatuses.has(patch.status.toLowerCase())
          ? patch.status.toLowerCase()
          : existing.status;
      const nextTags = Array.from(
        new Set([
          ...(existing.tags ?? []),
          ...(patch.tags ?? []).map((t) => t.trim()).filter(Boolean),
        ]),
      );

      const changed =
        nextBio !== existing.bio ||
        nextAppearance !== existing.appearance ||
        nextVoice !== existing.voice ||
        nextArc !== existing.arc ||
        nextRole !== existing.role ||
        nextStatus !== existing.status ||
        nextTags.length !== (existing.tags ?? []).length;

      if (!changed) {
        return { action: "unchanged", character: existing };
      }

      const updated: Character = {
        ...existing,
        role: nextRole,
        status: nextStatus,
        bio: nextBio,
        appearance: nextAppearance,
        voice: nextVoice,
        arc: nextArc,
        tags: nextTags,
      };
      await adapter.saveEntity(updated);
      set((state) => ({
        entities: state.entities.map((e) => (e.id === updated.id ? updated : e)),
      }));
      return { action: "updated", character: updated };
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

    // --- Auto-Entity surface suggestions ---
    addSurfaceSuggestions: (items) => {
      if (items.length === 0) return 0;
      const current = get().surfaceSuggestions;
      const existingKeys = new Set(
        current.map((s) => `${s.surface}:${s.targetType}:${s.title.toLowerCase()}`),
      );
      const fresh = items.filter((item) => {
        const key = `${item.surface}:${item.targetType}:${item.title.toLowerCase()}`;
        if (existingKeys.has(key)) return false;
        existingKeys.add(key);
        return true;
      });
      if (fresh.length === 0) return 0;
      const next = [...fresh, ...current];
      persistSurfaceSuggestions(get().project?.id, next);
      set({ surfaceSuggestions: next });
      return fresh.length;
    },

    acceptSurfaceSuggestion: async (id) => {
      const sg = get().surfaceSuggestions.find((s) => s.id === id);
      const { adapter, project, entities, plotBeats } = get();
      if (!sg || !adapter || !project) return false;

      if (sg.surface === "entities") {
        if (sg.targetType === "character") {
          await get().upsertCharacterFromAI({
            name: sg.payload.name || sg.title,
            ...(sg.payload.role ? { role: sg.payload.role } : {}),
            ...(sg.payload.status ? { status: sg.payload.status } : {}),
            bio: sg.payload.bio || sg.summary,
            ...(sg.payload.appearance ? { appearance: sg.payload.appearance } : {}),
            ...(sg.payload.voice ? { voice: sg.payload.voice } : {}),
            ...(sg.payload.arc ? { arc: sg.payload.arc } : {}),
            ...(sg.payload.tags ? { tags: sg.payload.tags } : {}),
          });
        } else {
          const worldKind = (
            ["location", "faction", "item", "glossary"].includes(sg.targetType)
              ? sg.targetType
              : "location"
          ) as WorldItemKind;
          const cleanName = (sg.payload.name || sg.title).trim();
          const existing = entities.find(
            (e): e is WorldItem =>
              "fields" in e &&
              e.kind === worldKind &&
              e.name.trim().toLowerCase() === cleanName.toLowerCase(),
          );
          const desc = (sg.payload.description || sg.summary).trim();
          if (existing) {
            const prevDesc = String(existing.fields.description ?? "").trim();
            const nextDesc =
              prevDesc && !prevDesc.toLowerCase().includes(desc.toLowerCase())
                ? `${prevDesc}\n${desc}`
                : prevDesc || desc;
            const updated: WorldItem = {
              ...existing,
              fields: { ...existing.fields, description: nextDesc },
            };
            await get().updateEntity(updated);
          } else {
            const base = emptyEntity(worldKind, project.id) as WorldItem;
            const created: WorldItem = {
              ...base,
              kind: worldKind,
              name: cleanName,
              fields: { ...base.fields, description: desc },
            };
            await adapter.saveEntity(created);
            set((state) => ({ entities: [...state.entities, created] }));
          }
        }
      } else if (sg.surface === "plot" || sg.surface === "timeline") {
        const act = sg.payload.act && sg.payload.act >= 1 && sg.payload.act <= 3 ? sg.payload.act : 1;
        const existing = plotBeats.find(
          (b) => b.title.trim().toLowerCase() === sg.title.trim().toLowerCase(),
        );
        if (existing) {
          const nextBody = existing.body.toLowerCase().includes(sg.summary.toLowerCase())
            ? existing.body
            : `${existing.body ? `${existing.body}\n` : ""}${sg.summary}`;
          await get().savePlotBeat({ ...existing, body: nextBody });
        } else {
          const sameActCount = plotBeats.filter((b) => b.act === act).length;
          const beat = createPlotBeat(
            `beat_${createUlid()}`,
            project.id,
            sg.title,
            act,
            sg.payload.beatType ?? "scene",
            sameActCount,
            sg.summary,
            sg.payload.chapterId,
          );
          await get().savePlotBeat(beat);
        }
      } else if (sg.surface === "whiteboard") {
        if (!get().board) {
          await get().loadBoard();
        }
        const currentBoard = get().board;
        const idx = currentBoard?.nodes.length ?? 0;
        const node: FlowNode = {
          id: `node_${createUlid()}`,
          type: sg.payload.nodeKind ?? "note",
          position: {
            x: 80 + (idx % 4) * 240,
            y: 80 + Math.floor(idx / 4) * 160,
          },
          data: {
            title: sg.title,
            text: sg.summary,
            body: sg.summary,
          },
        };
        await get().addBoardNode(node);
      }

      set((state) => {
        const next = state.surfaceSuggestions.filter((s) => s.id !== id);
        persistSurfaceSuggestions(state.project?.id, next);
        return { surfaceSuggestions: next };
      });
      return true;
    },

    mergeSurfaceSuggestion: async (suggestionId, targetId) => {
      const sg = get().surfaceSuggestions.find((s) => s.id === suggestionId);
      const { adapter, project, entities, plotBeats, board } = get();
      if (!sg || !adapter || !project || !targetId) return false;

      const appendUnique = (prev: string, incoming?: string): string => {
        const next = (incoming ?? "").trim();
        if (!next) return prev;
        const cur = prev.trim();
        if (!cur) return next;
        if (cur.toLowerCase().includes(next.toLowerCase())) return cur;
        return `${cur}\n${next}`;
      };

      if (sg.surface === "entities") {
        const target = entities.find((e) => e.id === targetId);
        if (!target) return false;

        if ("fields" in target) {
          const prevDesc = String(target.fields.description ?? "");
          const nextDesc = appendUnique(prevDesc, sg.payload.description || sg.summary);
          await get().updateEntity({
            ...target,
            fields: { ...target.fields, description: nextDesc },
          });
        } else if ("body" in target) {
          await get().updateEntity({
            ...target,
            body: appendUnique(target.body, sg.summary),
            tags: Array.from(new Set([...(target.tags ?? []), ...(sg.payload.tags ?? [])])),
          });
        } else {
          const validRoles = new Set(["protagonist", "antagonist", "supporting", "minor", "narrator"]);
          const validStatuses = new Set(["active", "inactive", "dead", "unseen"]);
          await get().updateEntity({
            ...target,
            bio: appendUnique(target.bio, sg.payload.bio || sg.summary),
            appearance: appendUnique(target.appearance, sg.payload.appearance),
            voice: appendUnique(target.voice, sg.payload.voice),
            arc: appendUnique(target.arc, sg.payload.arc),
            role:
              (!target.role || target.role === "supporting" || target.role === "minor") &&
              sg.payload.role &&
              validRoles.has(sg.payload.role.toLowerCase())
                ? sg.payload.role.toLowerCase()
                : target.role,
            status:
              sg.payload.status && validStatuses.has(sg.payload.status.toLowerCase())
                ? sg.payload.status.toLowerCase()
                : target.status,
            tags: Array.from(new Set([...(target.tags ?? []), ...(sg.payload.tags ?? [])])),
          });
        }
      } else if (sg.surface === "plot" || sg.surface === "timeline") {
        const beat = plotBeats.find((b) => b.id === targetId);
        if (!beat) return false;
        await get().savePlotBeat({
          ...beat,
          body: appendUnique(beat.body, sg.summary),
        });
      } else if (sg.surface === "whiteboard") {
        if (!board) await get().loadBoard();
        const node = get().board?.nodes.find((n) => n.id === targetId);
        if (!node) return false;
        const prevBody = String(node.data?.body ?? node.data?.text ?? "");
        const mergedBody = appendUnique(prevBody, sg.summary);
        await get().updateBoardNode({
          ...node,
          data: {
            ...node.data,
            body: mergedBody,
            text: mergedBody,
          },
        });
      }

      set((state) => {
        const next = state.surfaceSuggestions.filter((s) => s.id !== suggestionId);
        persistSurfaceSuggestions(state.project?.id, next);
        return { surfaceSuggestions: next };
      });
      return true;
    },

    denySurfaceSuggestion: (id) => {
      set((state) => {
        const next = state.surfaceSuggestions.filter((s) => s.id !== id);
        persistSurfaceSuggestions(state.project?.id, next);
        return { surfaceSuggestions: next };
      });
    },

    moveSurfaceSuggestionToNotes: async (id) => {
      const sg = get().surfaceSuggestions.find((s) => s.id === id);
      const { adapter, project } = get();
      if (!sg || !adapter || !project) return false;
      const base = emptyEntity("note", project.id) as Note;
      const note: Note = {
        ...base,
        body: `[${sg.targetType.toUpperCase()} — ${sg.action === "revise" ? "Revision" : "Addition"}] ${sg.title}\n\n${sg.summary}${sg.rationale ? `\n\nRationale: ${sg.rationale}` : ""}`,
        tags: Array.from(new Set(["ai-suggestion", sg.targetType, ...(sg.payload.tags ?? [])])),
      };
      await adapter.saveEntity(note);
      set((state) => {
        const next = state.surfaceSuggestions.filter((s) => s.id !== id);
        persistSurfaceSuggestions(state.project?.id, next);
        return {
          entities: [...state.entities, note],
          surfaceSuggestions: next,
        };
      });
      return true;
    },
  };
});
