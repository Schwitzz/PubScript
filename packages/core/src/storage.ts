/**
 * The StorageAdapter contract — the seam that makes web / desktop / local modes
 * possible. Defined once here; every feature codes against this, never a backend.
 * See PLAN.md §3.4.
 */

import type {
  Board,
  Book,
  Chapter,
  DocumentRef,
  Entity,
  NewProject,
  Project,
  ProjectMeta,
  AISession,
} from "./types.js";

/** Live-update events fanned out to subscribed clients. */
export type StoreEvent =
  | { type: "doc-changed"; projectId: string; docId: string; rev: number }
  | { type: "entity-changed"; projectId: string; entityId: string; kind: string }
  | { type: "board-changed"; projectId: string; boardId: string }
  | { type: "ai-session-changed"; projectId: string; sessionId: string }
  | { type: "presence"; projectId: string; users: unknown[] }
  | { type: "conflict"; docId: string; remoteRev: number };

export interface StorageAdapter {
  // projects
  listProjects(): Promise<ProjectMeta[]>;
  createProject(p: NewProject): Promise<Project>;
  getProject(id: string): Promise<Project>;

  // books & chapters
  createBook(b: { projectId: string; title: string }): Promise<Book>;
  listBooks(projectId: string): Promise<Book[]>;
  listChapters(bookId: string): Promise<Chapter[]>;

  // content (debounced autosave)
  saveDocument(doc: DocumentRef): Promise<void>;
  getChapter(id: string): Promise<Chapter | null>;
  saveEntity(e: Entity): Promise<void>;
  saveBoard(b: Board): Promise<void>;
  saveAISession(s: AISession): Promise<void>;

  // live updates
  onEvent(cb: (e: StoreEvent) => void): () => void;
}
