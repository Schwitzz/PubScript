/**
 * EntitiesView — the entity engine directory (Chunk #4).
 *
 * A tabbed, fuzzy-searchable directory of people, places, and notes. Each card
 * opens the create/edit drawer. A "New" control creates an entity of a chosen
 * kind. Characters show a relationship map in the drawer.
 */
import React from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ConsistencyIssue, Entity } from "@pubscript/core";
import { fuzzySort, findInconsistencies } from "@pubscript/core";
import { Button, Input, Select } from "@pubscript/ui";
import { useProjectStore } from "../../store/project-store.js";
import { EntityEditor } from "./EntityEditor.js";
import { entityLabel } from "./RelationshipEditor.js";

type TabId = "all" | "people" | "places" | "notes" | "consistency";

interface Tab {
  id: TabId;
  label: string;
  /** Filter predicate over entities, or null for "all". */
  match: (e: Entity) => boolean;
  /** When true, the tab shows a special view instead of entity cards. */
  special?: boolean;
}

const TABS: Tab[] = [
  { id: "all", label: "All", match: () => true },
  { id: "people", label: "People", match: (e) => "relationships" in e },
  { id: "places", label: "Places", match: (e) => "fields" in e },
  { id: "notes", label: "Notes", match: (e) => "body" in e },
  { id: "consistency", label: "Consistency", match: () => true, special: true },
];

const KIND_OPTIONS = [
  { value: "character", label: "Character" },
  { value: "world", label: "Place" },
  { value: "note", label: "Note" },
];

/** Human-readable text used for fuzzy matching. */
function searchText(e: Entity): string {
  if ("fields" in e) {
    return [e.name, e.kind, ...Object.values(e.fields).filter((v) => typeof v === "string")].join(" ");
  }
  if ("body" in e) {
    return [e.body, ...e.tags].join(" ");
  }
  const c = e;
  const rel = (c.relationships ?? []).map((r) => r.kind).join(" ");
  return [c.name, c.role, c.bio, c.appearance, c.voice, c.arc, c.status, rel, ...c.tags].join(" ");
}

export function EntitiesView() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const entities = useProjectStore((s) => s.entities);
  const createEntity = useProjectStore((s) => s.createEntity);
  const updateEntity = useProjectStore((s) => s.updateEntity);
  const deleteEntity = useProjectStore((s) => s.deleteEntity);

  const [tab, setTab] = React.useState<TabId>("all");
  const [query, setQuery] = React.useState("");
  const [newKind, setNewKind] = React.useState("character");
  const [draft, setDraft] = React.useState<Entity | null>(null);
  const [open, setOpen] = React.useState(false);

  // Run every consistency check over the current entities and chapters.
  const chapters = useProjectStore((s) => s.chapters);
  const issues = React.useMemo(() => findInconsistencies(chapters, entities), [chapters, entities]);

  // Open a specific entity when linked from elsewhere (e.g. the writing-view
  // context rail: `/characters?entity=<id>`).
  React.useEffect(() => {
    const id = searchParams.get("entity");
    if (!id) return;
    const e = entities.find((x) => x.id === id);
    if (e) {
      setDraft(e);
      setOpen(true);
    }
    // Clear the param so a reload doesn't re-open the drawer.
    navigate("/characters", { replace: true });
  }, [searchParams, entities, navigate]);

  const visible = React.useMemo(() => {
    const filtered = entities.filter((e) => TABS.find((t) => t.id === tab)!.match(e));
    return query ? fuzzySort(filtered, query, searchText) : filtered;
  }, [entities, tab, query]);

  const openNew = async () => {
    const e = await createEntity(newKind);
    setDraft(e);
    setOpen(true);
  };

  const openEntity = (e: Entity) => {
    setDraft(e);
    setOpen(true);
  };

  const save = (e: Entity) => {
    void updateEntity(e);
  };

  const remove = async (id: string) => {
    await deleteEntity(id);
    setOpen(false);
    setDraft(null);
  };

  return (
    <div className="ps-entities-view">
      <div className="ps-entity-toolbar">
        <div className="ps-entity-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={"ps-entity-tab" + (t.id === tab ? " active" : "")}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="ps-entity-new-group">
          <Select
            className="ps-entity-new-kind"
            value={newKind}
            options={KIND_OPTIONS}
            onChange={(ev) => setNewKind(ev.target.value)}
          />
          <Button onClick={openNew}>+ New</Button>
        </div>
      </div>

      <div className="ps-entity-search">
        <Input
          className="ps-entity-search-input"
          placeholder="Search entities…"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
        />
      </div>

      {tab === "consistency" ? (
        <ConsistencyPanel issues={issues} onOpenEntity={(id) => {
          const e = entities.find((x) => x.id === id);
          if (e) { setDraft(e); setOpen(true); }
        }} />
      ) : visible.length === 0 ? (
        <p className="ps-muted">No entities match.</p>
      ) : (
        <div className="ps-entity-grid">
          {visible.map((e) => (
            <button
              key={e.id}
              type="button"
              className="ps-entity-card"
              onClick={() => openEntity(e)}
            >
              <div className="ps-entity-card-top">
                <span className="ps-entity-type-badge">{badgeFor(e)}</span>
              </div>
              <div className="ps-entity-card-name">{entityLabel(e)}</div>
              <div className="ps-entity-card-sub">{subFor(e)}</div>
              {tagsFor(e).length > 0 && (
                <div className="ps-entity-card-tags">
                  {tagsFor(e).slice(0, 4).map((t) => (
                    <span key={t} className="ps-entity-tag">
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      <EntityEditor
        entity={draft}
        entities={entities}
        open={open}
        onClose={() => setOpen(false)}
        onSave={save}
        onDelete={remove}
      />
    </div>
  );
}

/** Short badge label for a card. */
function badgeFor(e: Entity): string {
  if ("fields" in e) return e.kind;
  if ("body" in e) return "note";
  return "person";
}

/** Secondary line shown under the name. */
function subFor(e: Entity): string {
  if ("fields" in e) return e.kind;
  if ("body" in e) return e.body.slice(0, 80) || "Note";
  const c = e;
  return c.role || c.status || "";
}

/** Tags for a card. */
function tagsFor(e: Entity): string[] {
  if ("fields" in e) return [];
  if ("body" in e) return e.tags;
  return e.tags;
}

interface ConsistencyPanelProps {
  issues: ConsistencyIssue[];
  onOpenEntity: (id: string) => void;
}

/**
 * Consistency tab — shows the combined output of `findInconsistencies()` as a
 * list of warnings. Each issue names the affected entity, which can be opened
 * in the editor drawer.
 */
function ConsistencyPanel({ issues, onOpenEntity }: ConsistencyPanelProps) {
  if (issues.length === 0) {
    return (
      <div className="ps-consistency-empty">
        <div className="ps-consistency-empty-icon">✓</div>
        <p className="ps-muted">No inconsistencies found. Your entity registry and chapters are consistent.</p>
      </div>
    );
  }

  return (
    <div className="ps-consistency-panel">
      <div className="ps-consistency-header">
        <span className="ps-consistency-count">{issues.length} issue{issues.length === 1 ? "" : "s"}</span>
      </div>
      <ul className="ps-consistency-list">
        {issues.map((issue, i) => (
          <li key={`${issue.kind}-${i}`} className="ps-consistency-item">
            <span className="ps-consistency-icon">{iconFor(issue)}</span>
            <div className="ps-consistency-body">
              <div className="ps-consistency-title">{titleFor(issue)}</div>
              <div className="ps-consistency-detail">{detailFor(issue)}</div>
            </div>
            {(issue.kind === "orphan-mention" || issue.kind === "dead-character-mentioned") && (
              <button
                type="button"
                className="ps-consistency-open"
                onClick={() => onOpenEntity(issue.entityId)}
              >
                Open
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Severity icon for an issue. */
function iconFor(issue: ConsistencyIssue): string {
  switch (issue.kind) {
    case "orphan-mention":
      return "⚠";
    case "dead-character-mentioned":
      return "💀";
    case "relationship-asymmetry":
      return "↔";
    default:
      return "•";
  }
}

/** Primary label for an issue. */
function titleFor(issue: ConsistencyIssue): string {
  switch (issue.kind) {
    case "orphan-mention":
      return `Orphaned mention in “${issue.chapterTitle}”`;
    case "dead-character-mentioned":
      return `Dead character mentioned in “${issue.chapterTitle}”`;
    case "relationship-asymmetry":
      return `Unreciprocated ${issue.relationship} relationship`;
    default:
      return "Consistency issue";
  }
}

/** Secondary explanation for an issue. */
function detailFor(issue: ConsistencyIssue): string {
  switch (issue.kind) {
    case "orphan-mention":
      return `A mention references an entity that no longer exists.`;
    case "dead-character-mentioned":
      return `${issue.name ?? "A character"} is marked dead but still appears in the chapter.`;
    case "relationship-asymmetry":
      return `${issue.fromName} lists ${issue.toName} as “${issue.relationship}”, but the feeling isn't recorded on the other side.`;
    default:
      return "";
  }
}
