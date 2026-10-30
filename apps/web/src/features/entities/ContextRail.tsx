/**
 * ContextRail — the right-hand rail on the writing surface.
 *
 * Shows four things about the current chapter:
 *   - characters mentioned in this chapter (auto-derived from `@` mentions),
 *   - pinned notes (the author's quick-reference stack),
 *   - notes linked to this chapter (`linkedTo`),
 *   - autosave revision history with one-click Restore rev #X when autosave is on.
 */
import React from "react";
import type { Chapter, Entity } from "@pubscript/core";
import { collectMentionsInDoc } from "@pubscript/core";
import { toast } from "@pubscript/ui";
import { useProjectStore } from "../../store/project-store.js";
import { useSettings } from "../../store/settings.js";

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

function formatRevTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function ContextRail({ chapter, entities, onOpenEntity }: ContextRailProps) {
  const autoSave = useSettings((s) => s.autoSave);
  const revisionsByChapter = useProjectStore((s) => s.revisionsByChapter);
  const restoreRevision = useProjectStore((s) => s.restoreRevision);

  const chapterRevisions = chapter ? (revisionsByChapter[chapter.id] ?? []) : [];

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

  const handleRestore = async (revId: string, revNum: number) => {
    if (!chapter) return;
    const ok = await restoreRevision(chapter.id, revId);
    if (ok) {
      toast.success(`Restored autosave rev #${revNum}`);
    }
  };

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
      {autoSave && chapter && (
        <section className="ps-context-section">
          <h3 className="ps-context-section-title">
            Autosave Revisions
            <span className="ps-context-count">{chapterRevisions.length}</span>
          </h3>
          {chapterRevisions.length === 0 ? (
            <p className="ps-context-empty">—</p>
          ) : (
            <div className="ps-sidebar-revisions-list">
              {chapterRevisions.slice(0, 10).map((rev, idx) => (
                <div key={rev.id} className="ps-sidebar-rev-item">
                  <div className="ps-sidebar-rev-info">
                    <span className="ps-sidebar-rev-num">rev #{rev.rev}</span>
                    <span className="ps-sidebar-rev-meta">
                      {rev.wordCount}w · {formatRevTime(rev.savedAt)}
                    </span>
                  </div>
                  {idx === 0 ? (
                    <span className="ps-sidebar-rev-current">Current</span>
                  ) : (
                    <button
                      type="button"
                      className="ps-sidebar-rev-restore"
                      title={`Restore ${chapter.title} to autosave rev #${rev.rev}`}
                      onClick={() => void handleRestore(rev.id, rev.rev)}
                    >
                      ↺ Restore rev #{rev.rev}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </aside>
  );
}

export default ContextRail;
