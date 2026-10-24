import { z } from "zod";

export const UserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  role: z.enum(["admin", "author"]),
  createdAt: z.string(),
});

export const ProjectSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  ownerId: z.string(),
  sharedWith: z.array(z.object({ userId: z.string(), perm: z.enum(["read", "edit"]) })),
  settings: z.record(z.unknown()),
  cover: z.object({ color: z.string(), emoji: z.string().optional() }),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ProjectMetaSchema = ProjectSchema;

export const BookSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  order: z.number().int(),
  chapters: z.array(z.any()),
});

export const ChapterSchema = z.object({
  id: z.string(),
  bookId: z.string(),
  projectId: z.string(),
  title: z.string(),
  doc: z.object({ type: z.literal("doc"), content: z.array(z.any()) }),
  rev: z.number().int(),
  order: z.number().int(),
  meta: z.object({ wordCount: z.number().int(), scenes: z.number().int(), updatedAt: z.string() }),
});

export const CharacterSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  role: z.string(),
  bio: z.string(),
  appearance: z.string(),
  voice: z.string(),
  relationships: z.string(),
  arc: z.string(),
  status: z.enum(["active", "archived"]),
  tags: z.array(z.string()),
});

export const WorldItemSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  kind: z.string(),
  name: z.string(),
  fields: z.record(z.string()),
});

export const NoteSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  body: z.string(),
  pinned: z.boolean(),
  tags: z.array(z.string()),
  linkedTo: z.array(z.string()),
});

export const EntitySchema = z.union([CharacterSchema, WorldItemSchema, NoteSchema]);

export const BoardSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  nodes: z.array(z.object({
    id: z.string(),
    kind: z.string(),
    label: z.string(),
    pos: z.object({ x: z.number(), y: z.number() }),
    data: z.record(z.unknown()),
  })),
  edges: z.array(z.object({ id: z.string(), from: z.string(), to: z.string(), label: z.string().optional() })),
});

export const AISessionSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  role: z.string(),
  model: z.string(),
  settings: z.record(z.unknown()),
  messages: z.array(z.object({ role: z.string(), content: z.string(), at: z.string() })),
  suggestions: z.array(z.object({ id: z.string(), kind: z.string(), text: z.string(), at: z.string() })),
});

/**
 * The schema registry: a single map of domain type name -> zod schema.
 * Adapters and the server validate against these so both backends agree.
 */
export const schemas = {
  User: UserSchema,
  Project: ProjectSchema,
  ProjectMeta: ProjectMetaSchema,
  Book: BookSchema,
  Chapter: ChapterSchema,
  Character: CharacterSchema,
  WorldItem: WorldItemSchema,
  Note: NoteSchema,
  Entity: EntitySchema,
  Board: BoardSchema,
  AISession: AISessionSchema,
} as const;

export type Schemas = typeof schemas;
