/**
 * Core domain types — the single source of truth for the PubScript data model.
 *
 * These interfaces are consumed by the app, the packages, AND the server.
 * Code against `packages/core`, never against a specific backend.
 *
 * All IDs are ULIDs (sortable, collision-free). All timestamps are UTC ISO-8601.
 * See PLAN.md §3.3.
 */

/** A user's role within an instance. */
export type Role = "admin" | "author";

/** Permission levels a user may hold over a project. */
export type Permission = "read" | "edit";

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  /** Whether the account is locked out (auth + admin API access). */
  disabled?: boolean | undefined;
  /** Optional, never required in v1. */
  passKey?: string;
  createdAt: string;
}

/** A single row in the instance audit log (CHUNK #10). */
export interface AuditLogEntry {
  id: string;
  /** ISO-8601 UTC timestamp of when the action occurred. */
  at: string;
  /** Id of the acting user, or `null` for system actions. */
  userId: string | null;
  /** Machine-readable action name, e.g. `user_create`, `share_grant`. */
  action: string;
  /** Free-form context for the action (email, targetId, perm, …). */
  detail: Record<string, unknown>;
}

export interface Project {
  id: string;
  projectId: string;
  title: string;
  ownerId: string;
  sharedWith: Array<{ userId: string; perm: Permission }>;
  settings: ProjectSettings;
  cover: Cover;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSettings {
  /** ISO language code used for spellcheck / grammar. */
  language: string;
  /** Default AI provider id for this project. */
  defaultProviderId?: string;
  [key: string]: unknown;
}

export interface Cover {
  color: string;
  /** Optional data-URI or remote URL. */
  image?: string;
}

/** Reduced project shape for list views. */
export interface ProjectMeta {
  id: string;
  projectId: string;
  title: string;
  ownerId: string;
  cover: Cover;
  createdAt: string;
  updatedAt: string;
  /** Permission the current user holds over this project. */
  perm: Permission;
  /** True when the current user owns the project. */
  owned: boolean;
}

export interface NewProject {
  title: string;
  cover?: Partial<Cover>;
  language?: string;
}

/** JSON form of a ProseMirror document (the TipTap schema). */
export interface ProseMirrorDoc {
  type: "doc";
  content: JsonNode[];
}

export type JsonNode = Record<string, unknown>;

export interface Book {
  id: string;
  projectId: string;
  title: string;
  order: number;
  chapters: Chapter[];
}

export interface Chapter {
  id: string;
  bookId: string;
  projectId: string;
  title: string;
  doc: ProseMirrorDoc;
  /** Optimistic-concurrency revision counter. */
  rev: number;
  order: number;
  meta: ChapterMeta;
}

export interface ChapterMeta {
  wordCount: number;
  /** Scene-break positions, computed from `doc`. */
  scenes: Array<{ from: number; to: number }>;
  updatedAt: string;
}

/** A scene is a `sceneBreak` node inside a document (Chunk 3). */
export interface SceneMeta {
  id: string;
  title?: string;
}

export interface Character {
  id: string;
  projectId: string;
  name: string;
  role: string;
  bio: string;
  appearance: string;
  voice: string;
  relationships: Array<{ targetId: string; kind: RelationshipKind; note: string }>;
  arc: string;
  status: string;
  tags: string[];
}

export type RelationshipKind =
  | "ally"
  | "rival"
  | "family"
  | "sibling"
  | "friend"
  | "spouse"
  | "partner"
  | "mentor"
  | "romantic"
  | "custom";

export type WorldItemKind = "location" | "faction" | "item" | "glossary" | "system";

export interface WorldItem {
  id: string;
  projectId: string;
  kind: WorldItemKind;
  name: string;
  fields: Record<string, string | string[]>;
}

export type BeatTemplate =
  | "three-act"
  | "save-the-cat"
  | "seven-point"
  | "custom";

export type BeatStatus = "draft" | "revised" | "locked";

export interface TimelineEvent {
  id: string;
  projectId: string;
  /** Either a fictional calendar or a real date. */
  when: { era?: string; day?: number } | string;
  title: string;
  description: string;
  chapterId?: string;
  links: string[];
}

export interface FlowNode {
  id: string;
  type: "character" | "world" | "chapter" | "note" | "image" | "group";
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type: "leads-to" | "contrasts" | "causes" | "custom";
  label?: string;
  color?: string;
  lineStyle?: "solid" | "dashed" | "dotted";
}

export interface Board {
  id: string;
  projectId: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface Note {
  id: string;
  projectId: string;
  body: string;
  pinned: boolean;
  tags: string[];
  linkedTo?: string;
}

/** Editor inline-review suggestion kinds. */
export type EditorSuggestionKind =
  | "replace"
  | "insert"
  | "delete"
  | "entity-update"
  | "draft";

/** AI suggestion kinds produced by the AI provider layer. */
export type SuggestionKind =
  | "brainstorm"
  | "outline"
  | "research"
  | "review"
  | "expand"
  | "summarize";

export type SuggestionStatus = "pending" | "accepted" | "rejected" | "pinned";

export interface SuggestionTarget {
  docId: string;
  /** A stable node anchor, not a raw offset (see PLAN.md §5.5). */
  range?: { nodeId: string };
  nodePath?: number[];
}

export interface Suggestion {
  id: string;
  sessionId: string;
  target: SuggestionTarget;
  before: string;
  after: string;
  rationale: string;
  kind: EditorSuggestionKind;
  status: SuggestionStatus;
}

/** Kinds of AI-backed sessions. */
export type SessionKind = "session" | "agent";

/** Role of a message within an AI session. */
export type AIMessageRole = "system" | "user" | "assistant";

/** A compressed image attachment carried on a user AI message (e.g. for mmproj vision). */
export interface AIImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  /** Data URL (`data:image/jpeg;base64,...`) ready for multimodal API payloads & thumbnails. */
  dataUrl: string;
  width?: number | undefined;
  height?: number | undefined;
}

/** A single message in an AI session. */
export interface AIMessage {
  id: string;
  createdAt: string;
  role: AIMessageRole;
  content: string;
  /** Optional image attachments sent with a user message when vision is enabled. */
  images?: AIImageAttachment[] | undefined;
  /** Optional model thinking/reasoning trace captured during generation. */
  reasoning?: string | undefined;
  /** Optional elapsed generation/thinking duration in milliseconds. */
  thinkingMs?: number | undefined;
}

/** Kind of an AI-generated note. */
export type NoteKind = "character" | "world" | "plot" | "theme" | "general";

/** Lifecycle status of an AI-generated note. */
export type NoteStatus = "draft" | "published";

/** An AI-generated note attached to a session. */
export interface AINote {
  id: string;
  sessionId: string;
  kind: NoteKind;
  title?: string;
  body: string;
  tags?: string[];
  status: NoteStatus;
  createdAt: string;
  updatedAt: string;
}

/** Lifecycle status of an AI-generated suggestion. */
export type AISuggestionStatus =
  | "pending"
  | "applied"
  | "accepted"
  | "rejected";

/** An AI-generated suggestion attached to a session. */
export interface AISuggestion {
  id: string;
  sessionId: string;
  createdAt: string;
  kind: SuggestionKind;
  title: string;
  text: string;
  summary: string;
  lineNumber?: number | undefined;
  chapterId?: string | undefined;
  originalText?: string | undefined;
  newText?: string | undefined;
  prefixContext?: string | undefined;
  suffixContext?: string | undefined;
  anchorIndex?: number | undefined;
  spanLength?: number | undefined;
  status: AISuggestionStatus;
  appliedAt?: string | undefined;
  resolvedAt?: string | undefined;
  resolution?: "accepted" | "rejected" | undefined;
}

/** An AI-backed session with its messages, suggestions, and notes. */
export interface AISession {
  id: string;
  projectId: string;
  title: string;
  kind: SessionKind;
  archived?: boolean | undefined;
  agentId?: string | undefined;
  providerId?: string | undefined;
  model?: string | undefined;
  messages: AIMessage[];
  suggestions: AISuggestion[];
  notes: AINote[];
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
}

/** A reference to a document that can be saved through the adapter. */
export interface DocumentRef {
  id: string;
  projectId: string;
  bookId?: string;
  title: string;
  doc: ProseMirrorDoc;
  rev: number;
}

/**
 * A plot beat — the atomic unit of story structure. Beats are ordered within
 * an act and carry a `type` that drives the timeline's colour coding. They are
 * the source of truth for the timeline; the timeline is a derived view.
 * See CHUNK #5 step 1.
 */
export type PlotBeatType =
  | "setup"
  | "conflict"
  | "turn"
  | "climax"
  | "resolution"
  | "scene"
  | "note";

export interface PlotBeat {
  id: string;
  projectId: string;
  title: string;
  body: string;
  /** Act number (1, 2, 3, …). Beats are grouped and ordered by act. */
  act: number;
  /** Structural role; drives timeline colour and the template palette. */
  type: PlotBeatType;
  /** Order within the act (0-based). Lower comes first. */
  order: number;
  /** Progress status. Beats move draft → revised → locked. Locked beats are
   * read-only until explicitly unlocked. */
  status: PlotBeatStatus;
  /** Optional link to the chapter this beat belongs to. */
  chapterId?: string | undefined;
  /** Optional links to entities (characters, locations, …) referenced in this
   * beat. Stored as entity IDs. */
  entityIds?: string[] | undefined;
  createdAt: string;
  updatedAt: string;
}

/** The progress status of a plot beat. */
export type PlotBeatStatus = "draft" | "revised" | "locked";

/** A generic entity — the discriminated union handled by the entity engine. */
export type Entity = Character | WorldItem | Note;
