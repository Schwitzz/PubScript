/**
 * ContextRail — the right-hand rail on the writing surface.
 *
 * Shows three things about the current chapter:
 *   - characters mentioned in this chapter (auto-derived from `@` mentions),
 *   - pinned notes (the author's quick-reference stack),
 *   - notes linked to this chapter (`linkedTo`).
 *
 * Each item opens its entity sheet when clicked.
 */
import React from "react";
import type { Chapter, Entity } from "@pubscript/core";
import { collectMentionsInDoc } from "@pubscript/core";

interface ContextRailProps {
  chapter: Chapter | null;
  entities: Entity[];
  onOpenEntity: (id: string) => void;
}

/** True for a character entity (has `relationships`, no `fields`/`body`). */
function isCharacter(e: Entity): e is Extract<Entity, { relationships: unknown }> {
  return !("fields" in e) && !("body" in e);
}

/** A short label for an entity in the rail, regardless of kind. */
function label(e: Entity): string {
  if ("fields" in e) return e.name;
  if ("body" in e) return e.body.trim().slice(0, 40) || "(untitled note)";
  return e.name;
}

export function ContextRail({ chapter, entities, onOpenEntity }: ContextRailProps) {
  const mentionedIds = chapter ? collectMentionsInDoc(chapter.doc) : new Set<string>();

  // Characters mentioned in this chapter, in mention order, deduped.
  const mentionedChars = React.useMemo(() => {
    const seen = new Set<string>();
    const out: Entity[] = [];
    for (const id of mentionedIds) {
      if (seen.has(id)) continue;
      const e = entities.find((x) => x.id === id);
      if (e && isCharacter(e) && !seen.has(id)) {
        seen.add(id);
        out.push(e);
      }
    }
    return out;
  }, [mentionedIds, entities]);

  const pinnedNotes = React.useMemo(
    () => entities.filter((e) => "body" in e && e.pinned),
    [entities],
  );

  const relatedNotes = React.useMemo(
    () => entities.filter((e) => "body" in e && e.linkedTo === chapter?.id),
    [entities, chapter?.id],
  );

  const Section = ({
    title,
    items,
  }: {
    title: string;
    items: Entity[];
  }) => (
    <section className="ps-context-section">
      <h3 className="ps-context-section-title">
        {title}
        <span className="ps-context-count">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="ps-context-empty">—</p>
      ) : (
        <ul className="ps-context-list">
          {items.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className="ps-context-item"
                onClick={() => onOpenEntity(e.id)}
              >
                <span className="ps-context-item-name">{label(e)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <aside className="ps-context-rail">
      <Section title="In this chapter" items={mentionedChars} />
      <Section title="Pinned" items={pinnedNotes} />
      <Section title="Linked notes" items={relatedNotes} />
    </aside>
  );
}

export default ContextRail;
