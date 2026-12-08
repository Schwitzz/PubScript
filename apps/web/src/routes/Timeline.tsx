/**
 * Timeline — a derived, reading-order view of the plot beats.
 *
 * Unlike the Plot board (the editable source of truth), the Timeline is a
 * read-only scroll through every beat in act-then-order sequence, grouped by
 * act. Beats can be filtered by text search, chapter, and by the characters
 * mentioned in their body (matched against the project's entities).
 */
import { type PlotBeat, type Entity } from "@pubscript/core";
import { Badge, Button, Input } from "@pubscript/ui";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/project-store.js";
import { SurfaceSuggestionsTray } from "../components/SurfaceSuggestionsTray.js";

const ACTS = [
  { n: 1, title: "Act I", subtitle: "Setup" },
  { n: 2, title: "Act II", subtitle: "Confrontation" },
  { n: 3, title: "Act III", subtitle: "Resolution" },
];

const TYPE_LABELS: Record<PlotBeat["type"], string> = {
  setup: "Setup",
  conflict: "Conflict",
  turn: "Turn",
  climax: "Climax",
  resolution: "Resolution",
  scene: "Scene",
  note: "Note",
};

const TYPE_BADGE: Record<PlotBeat["type"], "neutral" | "accent" | "success" | "warning" | "danger"> = {
  setup: "neutral",
  conflict: "danger",
  turn: "warning",
  climax: "danger",
  resolution: "success",
  scene: "accent",
  note: "neutral",
};

/**
 * Return the ids of entities whose name appears in the beat body. Used to
 * attribute a beat to the characters mentioned in it.
 */
function entityIdsInBody(body: string, entities: Entity[]): string[] {
  const found = new Set<string>();
  const haystack = body.toLowerCase();
  for (const entity of entities) {
    const name = "name" in entity ? entity.name : "";
    if (name && haystack.includes(name.toLowerCase())) {
      found.add(entity.id);
    }
  }
  return [...found];
}

export function Timeline() {
  const { plotBeats, entities, chapters } = useProjectStore();
  const [search, setSearch] = useState("");
  const [chapterFilter, setChapterFilter] = useState<string>("all");
  const [characterFilter, setCharacterFilter] = useState<string>("all");

  const ordered = useMemo(
    () => [...plotBeats].sort((a, b) => a.act - b.act || a.order - b.order),
    [plotBeats],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ordered.filter((beat) => {
      // Text search across title and body.
      if (q) {
        const hay = `${beat.title} ${beat.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      // Chapter filter.
      if (chapterFilter !== "all") {
        if (beat.chapterId !== chapterFilter) return false;
      }
      // Character filter: keep beats whose body mentions the selected entity.
      if (characterFilter !== "all") {
        const ids = entityIdsInBody(beat.body, entities);
        if (!ids.includes(characterFilter)) return false;
      }
      return true;
    });
  }, [ordered, search, chapterFilter, characterFilter, entities]);

  const hasFilters = search !== "" || chapterFilter !== "all" || characterFilter !== "all";

  function clearFilters() {
    setSearch("");
    setChapterFilter("all");
    setCharacterFilter("all");
  }

  return (
    <div className="timeline">
      <div className="timeline__header">
        <div>
          <h1 className="heading">Timeline</h1>
          <p className="muted">
            {filtered.length} beat{filtered.length === 1 ? "" : "s"} in reading order
            {hasFilters ? " (filtered)" : "."}
          </p>
        </div>
      </div>

      <SurfaceSuggestionsTray surface="timeline" />

      <div className="timeline__filters">
        <div className="timeline__filter-group">
          <label className="timeline__filter-label">
            <span>Search</span>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or body…"
              aria-label="Search beats"
            />
          </label>
        </div>

        <div className="timeline__filter-group">
          <label className="timeline__filter-label">
            <span>Chapter</span>
            <select
              className="field__select"
              value={chapterFilter}
              onChange={(e) => setChapterFilter(e.target.value)}
            >
              <option value="all">All chapters</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title || "Untitled chapter"}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="timeline__filter-group">
          <label className="timeline__filter-label">
            <span>Character</span>
            <select
              className="field__select"
              value={characterFilter}
              onChange={(e) => setCharacterFilter(e.target.value)}
            >
              <option value="all">Any character</option>
              {entities
                .filter((e) => "name" in e && e.name)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {("name" in e && e.name) || "Unknown"}
                  </option>
                ))}
            </select>
          </label>
        </div>

        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      <div className="timeline__flow">
        {filtered.length === 0 && (
          <div className="timeline__empty">No beats match the current filters.</div>
        )}
        {ACTS.map((act) => {
          const beats = filtered.filter((b) => b.act === act.n);
          if (beats.length === 0) return null;
          return (
            <section key={act.n} className="timeline__act">
              <div className="timeline__act-label">
                <div className="timeline__act-label-left">
                  <h2 className="timeline__act-title">
                    {act.title}
                    <span className="timeline__act-sub">{act.subtitle}</span>
                  </h2>
                  <span className="timeline__act-count">{beats.length}</span>
                </div>
              </div>

              <div className="timeline__track">
                {beats.map((beat, i) => (
                  <article key={beat.id} className="timeline__item">
                    <div className="timeline__dot">
                      <span className="timeline__dot-inner" />
                    </div>
                    {i < beats.length - 1 && <div className="timeline__connector" />}
                    <div className="timeline__card">
                      <div className="timeline__card-top">
                        <Badge variant={TYPE_BADGE[beat.type]}>
                          {TYPE_LABELS[beat.type]}
                        </Badge>
                        <span className="muted timeline__order">#{beat.order + 1}</span>
                      </div>
                      <h3 className="timeline__card-title">{beat.title || "Untitled beat"}</h3>
                      {beat.chapterId && (
                        <span className="muted timeline__chapter">
                          {chapters.find((c) => c.id === beat.chapterId)?.title || "Chapter"}
                        </span>
                      )}
                      {beat.body && <p className="timeline__card-body">{beat.body}</p>}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
