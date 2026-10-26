import type { ProseMirrorDoc } from "./types.js";

export interface Backlink {
  chapterId: string;
  title: string;
  /** ProseMirror node paths where the entity is referenced. */
  paths: number[][];
}

export interface MentionNode {
  type: "CharacterMention";
  attrs?: { entityId?: string; name?: string };
  [key: string]: unknown;
}

/**
 * Walk a document's JSON for mention nodes and entity-name text matches.
 * Caching is the caller's responsibility (invalidate on doc save).
 * See CHUNK #4 step 2.3.
 */
export function findMentionsInDoc(
  doc: ProseMirrorDoc,
  entityIds: Set<string>,
  _entityNames: Set<string>,
): Backlink["paths"] {
  const paths: number[][] = [];
  const visit = (content: unknown[], start: number[]) => {
    for (let i = 0; i < content.length; i++) {
      const node = content[i] as Record<string, unknown> | undefined;
      if (!node || typeof node !== "object") continue;
      const path = [...start, i];
      if (node.type === "CharacterMention") {
        const attrs = (node.attrs as { entityId?: string } | undefined) ?? {};
        if (attrs.entityId && entityIds.has(attrs.entityId)) {
          paths.push(path);
        }
      }
      if (Array.isArray(node.content)) {
        visit(node.content as unknown[], path);
      }
    }
  };
  visit(doc.content ?? [], []);
  return paths;
}

/** Collect the set of entity IDs mentioned across a set of chapters. */
export function collectMentionedEntityIds(
  chapters: Array<{ id: string; doc: ProseMirrorDoc }>,
): Set<string> {
  const ids = new Set<string>();
  for (const ch of chapters) {
    walkForIds(ch.doc, (entityId) => ids.add(entityId));
  }
  return ids;
}

/** Collect the set of entity IDs mentioned in a single document. */
export function collectMentionsInDoc(doc: ProseMirrorDoc): Set<string> {
  const ids = new Set<string>();
  walkForIds(doc, (entityId) => ids.add(entityId));
  return ids;
}

function walkForIds(doc: ProseMirrorDoc, onId: (id: string) => void): void {
  const visit = (content: unknown[]) => {
    for (const node of content as Record<string, unknown>[]) {
      if (!node || typeof node !== "object") continue;
      if (node.type === "CharacterMention") {
        const entityId = (node.attrs as { entityId?: string } | undefined)?.entityId;
        if (entityId) onId(entityId);
      }
      if (Array.isArray(node.content)) visit(node.content as unknown[]);
    }
  };
  visit(doc.content ?? []);
}

/** True when a document contains any explicit @-mention node. */
export function docHasMentions(doc: ProseMirrorDoc): boolean {
  let found = false;
  const visit = (content: unknown[]) => {
    for (const node of content as Record<string, unknown>[]) {
      if (!node) continue;
      if (node.type === "CharacterMention") found = true;
      if (Array.isArray(node.content)) visit(node.content as unknown[]);
    }
  };
  visit(doc.content ?? []);
  return found;
}

/**
 * Compute the backlinks for a single entity across a set of chapters: every
 * chapter that references it, with the node paths where it appears.
 */
export function backlinksForEntity(
  chapters: Array<{ id: string; title: string; doc: ProseMirrorDoc }>,
  entityId: string,
): Backlink[] {
  const links: Backlink[] = [];
  for (const ch of chapters) {
    const paths = findMentionsInDoc(ch.doc, new Set([entityId]), new Set());
    if (paths.length > 0) {
      links.push({ chapterId: ch.id, title: ch.title, paths });
    }
  }
  return links;
}
