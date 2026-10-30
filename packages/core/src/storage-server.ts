import type {
  AISession,
  Board,
  Book,
  Chapter,
  DocumentRef,
  Entity,
  NewProject,
  Project,
  ProjectMeta,
  PlotBeat,
} from "./types.js";
import type { StorageAdapter, StoreEvent } from "./storage.js";

export interface ServerClientOptions {
  /** Base URL of the PubScript server, e.g. `http://localhost:8080` or `""` for same-origin. */
  baseUrl: string;
  /** Provide a custom fetch (e.g. for tests). Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Returns the current bearer token, if any. */
  getToken?: () => string | null | Promise<string | null>;
}

/**
 * The server `StorageAdapter`: the same contract as `storageLocal`, backed by
 * the PubScript REST API. This is what makes "code against core, not a
 * backend" concrete — the app uses one interface whether it talks to the
 * server or to IndexedDB.
 */
export function createServerClient(opts: ServerClientOptions): StorageAdapter {
  const fetchImpl: typeof fetch = opts.fetch ?? fetch;

  async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    const token = await opts.getToken?.();
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetchImpl(`${opts.baseUrl}${path}`, {
      method,
      credentials: "include",
      headers,
      body: body === undefined ? null : JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`PubScript ${method} ${path} -> ${res.status}: ${text}`);
    }
    return (await res.json()) as T;
  }

  return {
    async listProjects(): Promise<ProjectMeta[]> {
      const r = await req<{ projects: ProjectMeta[] }>("GET", "/api/projects");
      return r.projects;
    },

    async createProject(p: NewProject & { id?: string }): Promise<Project> {
      const r = await req<{ project: Project }>("POST", "/api/projects", {
        ...(p.id ? { id: p.id } : {}),
        title: p.title,
        language: p.language,
        cover: p.cover,
      });
      return r.project;
    },

    async getProject(id: string): Promise<Project> {
      const r = await req<{ project: Project }>("GET", `/api/projects/${id}`);
      return r.project;
    },

    async deleteProject(id: string): Promise<void> {
      await req("DELETE", `/api/projects/${id}`);
    },

    async createBook(b: { projectId: string; title: string }): Promise<Book> {
      const r = await req<{ book: Book }>("POST", `/api/projects/${b.projectId}/books`, {
        title: b.title,
      });
      return r.book;
    },

    async listBooks(projectId: string): Promise<Book[]> {
      const r = await req<{ books: Book[] }>("GET", `/api/projects/${projectId}/books`);
      return r.books;
    },

    async listChapters(bookId: string): Promise<Chapter[]> {
      const r = await req<{ chapters: Chapter[] }>("GET", `/api/books/${bookId}/chapters`);
      return r.chapters;
    },

    async saveDocument(doc: DocumentRef): Promise<void> {
      await req("POST", `/api/chapters/${doc.id}/autosave`, {
        rev: doc.rev,
        doc: doc.doc,
        title: doc.title,
        projectId: doc.projectId,
        bookId: doc.bookId,
      });
    },

    async getChapter(id: string): Promise<Chapter | null> {
      try {
        const r = await req<{ chapter: Chapter }>("GET", `/api/chapters/${id}`);
        return r.chapter;
      } catch {
        return null;
      }
    },

    async deleteChapter(id: string): Promise<void> {
      await req("DELETE", `/api/chapters/${id}`);
    },

    async saveEntity(e: Entity): Promise<void> {
      if ("fields" in e) {
        // WorldItem — the server nests the world kind inside `fields`.
        await req("POST", `/api/projects/${e.projectId}/entities`, {
          id: e.id,
          kind: "world",
          name: e.name,
          fields: { kind: e.kind, ...e.fields },
        });
      } else if ("body" in e) {
        // Note
        await req("POST", `/api/projects/${e.projectId}/entities`, {
          id: e.id,
          kind: "note",
          body: e.body,
          pinned: e.pinned,
          tags: e.tags,
          linkedTo: e.linkedTo,
        });
      } else {
        // Character
        await req("POST", `/api/projects/${e.projectId}/entities`, {
          id: e.id,
          kind: "character",
          name: e.name,
          role: e.role,
          bio: e.bio,
          appearance: e.appearance,
          voice: e.voice,
          relationships: e.relationships,
          arc: e.arc,
          status: e.status,
          tags: e.tags,
        });
      }
    },

    async listEntities(projectId: string, kind?: string): Promise<Entity[]> {
      const params = new URLSearchParams();
      if (kind) params.set("kind", kind);
      const qs = params.toString();
      const res = await req<{ entities: Entity[] }>(
        "GET",
        `/api/projects/${projectId}/entities${qs ? `?${qs}` : ""}`,
      );
      return res.entities;
    },

    async getEntity(projectId: string, kind: string, id: string): Promise<Entity | null> {
      try {
        const res = await req<{ entity: Entity }>(
          "GET",
          `/api/projects/${projectId}/entities/${kind}/${id}`,
        );
        return res.entity;
      } catch {
        return null;
      }
    },

    async deleteEntity(projectId: string, kind: string, id: string): Promise<void> {
      await req("DELETE", `/api/projects/${projectId}/entities/${kind}/${id}`);
    },

    async searchEntities(projectId: string, q: string): Promise<Entity[]> {
      const res = await req<{ entities: Entity[] }>(
        "GET",
        `/api/projects/${projectId}/entities?q=${encodeURIComponent(q)}`,
      );
      return res.entities;
    },

    async saveBoard(b: Board): Promise<void> {
      await req("POST", `/api/projects/${b.projectId}/boards`, {
        id: b.id,
        nodes: b.nodes,
        edges: b.edges,
      });
    },

    async getBoard(projectId: string): Promise<Board | null> {
      const res = await req<{ boards: Board[] }>(
        "GET",
        `/api/projects/${projectId}/boards`,
      );
      return res.boards[0] ?? null;
    },

    async listPlotBeats(projectId: string): Promise<PlotBeat[]> {
      const res = await req<{ beats: PlotBeat[] }>(
        "GET",
        `/api/projects/${projectId}/beats`,
      );
      return res.beats;
    },

    async savePlotBeat(b: PlotBeat): Promise<void> {
      await req("POST", `/api/projects/${b.projectId}/beats`, {
        id: b.id,
        projectId: b.projectId,
        title: b.title,
        body: b.body,
        act: b.act,
        type: b.type,
        order: b.order,
        status: b.status,
        chapterId: b.chapterId,
        entityIds: b.entityIds,
      });
    },

    async deletePlotBeat(projectId: string, id: string): Promise<void> {
      await req("DELETE", `/api/projects/${projectId}/beats/${id}`);
    },

    async saveAISession(s: AISession): Promise<void> {
      await req("POST", `/api/projects/${s.projectId}/ai/sessions`, {
        id: s.id,
        title: s.title,
        kind: s.kind,
        messages: s.messages,
        suggestions: s.suggestions,
        notes: s.notes,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        lastMessageAt: s.lastMessageAt,
      });
    },

    onEvent(_cb: (e: StoreEvent) => void): () => void {
      return () => {};
    },
  };
}

export type StorageServer = ReturnType<typeof createServerClient>;
