/**
 * Plot board — the three-act structure of the story.
 *
 * Renders every `PlotBeat` for the active project as a card in one of three
 * act columns. Beats can be created from a template, edited inline (via a
 * modal), reordered by dragging within/across acts, and deleted. Beats carry a
 * progress status (`draft` → `revised` → `locked`); locked beats are read-only
 * until explicitly unlocked. The board is the source of truth for the derived
 * Timeline.
 *
 * See CHUNK #5 step 1.
 */
import {
  createPlotBeat,
  type Chapter,
  type Entity,
  type PlotBeat,
  type PlotBeatType,
  type PlotBeatStatus,
} from "@pubscript/core";
import { Badge, Button, Input, Modal } from "@pubscript/ui";
import { createUlid } from "@pubscript/core";
import { useMemo, useState } from "react";
import { useProjectStore } from "../store/project-store.js";
import {
  PLOT_TEMPLATES,
  templateToBeats,
  type PlotTemplate,
} from "../features/plot/templates.js";

const ACTS = [
  { n: 1, title: "Act I", subtitle: "Setup" },
  { n: 2, title: "Act II", subtitle: "Confrontation" },
  { n: 3, title: "Act III", subtitle: "Resolution" },
];

const TYPE_LABELS: Record<PlotBeatType, string> = {
  setup: "Setup",
  conflict: "Conflict",
  turn: "Turn",
  climax: "Climax",
  resolution: "Resolution",
  scene: "Scene",
  note: "Note",
};

const TYPE_BADGE: Record<PlotBeatType, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  setup: "neutral",
  conflict: "danger",
  turn: "warning",
  climax: "danger",
  resolution: "success",
  scene: "accent",
  note: "neutral",
};

const STATUS_LABELS: Record<PlotBeatStatus, string> = {
  draft: "Draft",
  revised: "Revised",
  locked: "Locked",
};

const STATUS_BADGE: Record<PlotBeatStatus, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  draft: "neutral",
  revised: "accent",
  locked: "success",
};

/** Group beats by act, preserving the store's act-then-order sort. */
function groupByAct(beats: PlotBeat[]): Record<number, PlotBeat[]> {
  const groups: Record<number, PlotBeat[]> = { 1: [], 2: [], 3: [] };
  for (const beat of beats) {
    const act = Math.max(1, Math.min(3, beat.act));
    groups[act]!.push(beat);
  }
  return groups;
}

/** A human-readable label for an entity, regardless of its kind. */
function entityLabel(e: Entity): string {
  if ("name" in e) return e.name;
  return (e.body || "Untitled note").slice(0, 40);
}

/**
 * Progress through the story: the share of beats that are `revised` or `locked`
 * out of the total. Locked beats count as complete.
 */
function beatProgress(beats: PlotBeat[]): { revised: number; total: number; pct: number } {
  const total = beats.length;
  const revised = beats.filter((b) => b.status === "revised" || b.status === "locked").length;
  return { revised, total, pct: total === 0 ? 0 : Math.round((revised / total) * 100) };
}

export function Plot() {
  const { plotBeats, savePlotBeat, deletePlotBeat, reorderPlotBeats, chapters, entities } =
    useProjectStore();
  const [editing, setEditing] = useState<PlotBeat | null>(null);
  const [creating, setCreating] = useState<boolean>(false);
  const [dragId, setDragId] = useState<string | null>(null);

  const groups = useMemo(() => groupByAct(plotBeats), [plotBeats]);
  const progress = useMemo(() => beatProgress(plotBeats), [plotBeats]);

  const actBeats = (act: number) => groups[act]!.sort((a, b) => a.order - b.order);

  function handleTemplate(template: PlotTemplate) {
    setCreating(false);
    const { project } = useProjectStore.getState();
    if (!project) return;
    const beats = templateToBeats(template, project.id);
    void Promise.all(beats.map((b) => savePlotBeat(b)));
  }

  async function handleAdd(act: number, type: PlotBeatType) {
    const beat = createPlotBeat(createUlid(), "", "", act, type, actBeats(act).length);
    await savePlotBeat(beat);
    setCreating(false);
    setEditing(beat);
  }

  async function handleSave(beat: PlotBeat) {
    await savePlotBeat(beat);
    setEditing(null);
  }

  async function handleDelete(id: string) {
    await deletePlotBeat(id);
  }

  function onDragStart(id: string) {
    setDragId(id);
  }
  function onDragEnd() {
    setDragId(null);
  }

  async function onDrop(act: number, e: React.DragEvent) {
    e.preventDefault();
    if (!dragId) return;
    const beats = [...plotBeats];
    const idx = beats.findIndex((b) => b.id === dragId);
    if (idx === -1) return;
    const moved = beats[idx]!;
    // Locked beats cannot be moved.
    if (moved.status === "locked") return;
    // Move to the target act, then to the end of that act's ordering.
    beats.splice(idx, 1);
    const target = beats.filter((b) => b.act === act);
    const newOrder = target.length;
    const updated = { ...moved, act, order: newOrder, updatedAt: new Date().toISOString() };
    await savePlotBeat(updated);
    await reorderPlotBeats(beats);
    setDragId(null);
  }

  return (
    <div className="plot">
      <div className="plot__header">
        <div>
          <h1 className="heading">Plot</h1>
          <p className="muted">
            {plotBeats.length} beat{plotBeats.length === 1 ? "" : "s"} across three acts.
          </p>
          {plotBeats.length > 0 && (
            <div className="plot__progress">
              <div
                className="plot__progress-bar"
                style={{ width: `${progress.pct}%` }}
              />
              <span className="plot__progress-label">
                {progress.revised}/{progress.total} revised or locked ({progress.pct}%)
              </span>
            </div>
          )}
        </div>
        <Button variant="accent" onClick={() => setCreating(true)}>
          + Add beat
        </Button>
      </div>

      <div className="plot__board">
        {ACTS.map((act) => (
          <section
            key={act.n}
            className={`plot__column plot__column--act-${act.n}${dragId !== null ? "plot__column--drop" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => onDrop(act.n, e)}
          >
            <header className="plot__column-head">
              <div>
                <h2 className="plot__column-title">
                  {act.title}
                  <span className="plot__count">{actBeats(act.n).length}</span>
                </h2>
                <p className="muted plot__column-sub">{act.subtitle}</p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCreating(true)}
              >
                +
              </Button>
            </header>

            <div className="plot__cards">
              {actBeats(act.n).length === 0 && (
                <div className="plot__empty">Drag beats here or add one.</div>
              )}
              {actBeats(act.n).map((beat) => (
                <article
                  key={beat.id}
                  className={`plot__card${dragId === beat.id ? "plot__card--dragging" : ""}${beat.status === "locked" ? "plot__card--locked" : ""}`}
                  draggable
                  onDragStart={() => onDragStart(beat.id)}
                  onDragEnd={onDragEnd}
                  onClick={() => setEditing(beat)}
                >
                  <div className="plot__card-top">
                    <Badge variant={TYPE_BADGE[beat.type]}>
                      {TYPE_LABELS[beat.type]}
                    </Badge>
                    {beat.status === "locked" && (
                      <Badge variant={STATUS_BADGE[beat.status]}>🔒</Badge>
                    )}
                    <button
                      className="plot__delete"
                      title="Delete beat"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(beat.id);
                      }}
                    >
                      ×
                    </button>
                  </div>
                  <h3 className="plot__card-title">{beat.title || "Untitled beat"}</h3>
                  {beat.body && <p className="plot__card-body">{beat.body}</p>}
                  <div className="plot__card-links">
                    {beat.chapterId && (
                      <Badge variant="neutral" title="Linked chapter">
                        📖
                      </Badge>
                    )}
                    {(beat.entityIds ?? []).map((id) => {
                      const entity = entities.find((e) => e.id === id);
                      if (!entity) return null;
                      const label = entityLabel(entity);
                      return (
                        <Badge key={id} variant="accent" title={label}>
                          {label.slice(0, 12)}
                        </Badge>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Template picker */}
      {creating && (
        <Modal
          open={creating}
          title="Add beats"
          onClose={() => setCreating(false)}
          footer={
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          }
        >
          <div className="plot__templates">
            <p className="muted plot__templates-hint">
              Start from a structural template, or add a single blank beat.
            </p>
            {PLOT_TEMPLATES.map((template) => (
              <button
                key={template.id}
                className="plot__template"
                onClick={() => handleTemplate(template)}
              >
                <div>
                  <div className="plot__template-name">{template.name}</div>
                  <div className="muted plot__template-desc">{template.description}</div>
                </div>
                <span className="plot__template-count">{template.beats.length} beats</span>
              </button>
            ))}
            <div className="plot__templates-divider">or add one beat</div>
            <div className="plot__template-types">
              {TEMPLATE_TYPES.map((type) => (
                <button
                  key={type}
                  className="plot__template plot__template--type"
                  onClick={() => handleAdd(1, type)}
                >
                  <Badge variant={TYPE_BADGE[type]}>{TYPE_LABELS[type]}</Badge>
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {/* Edit modal */}
      {editing && (
        <EditModal
          open={editing !== null}
          beat={editing}
          onClose={() => setEditing(null)}
          onSave={handleSave}
          onDelete={handleDelete}
          chapters={chapters}
          entities={entities}
        />
      )}
    </div>
  );
}

const TEMPLATE_TYPES: PlotBeatType[] = ["setup", "conflict", "turn", "climax", "resolution", "scene", "note"];

interface EditModalProps {
  open: boolean;
  beat: PlotBeat;
  onClose: () => void;
  onSave: (beat: PlotBeat) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  chapters: Chapter[];
  entities: Entity[];
}

function EditModal({ open, beat, onClose, onSave, onDelete, chapters, entities }: EditModalProps) {
  const [draft, setDraft] = useState<PlotBeat>(beat);

  function updateField<K extends keyof PlotBeat>(key: K, value: PlotBeat[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function save() {
    await onSave(draft);
  }

  function toggleEntity(id: string) {
    const current = draft.entityIds ?? [];
    const next = current.includes(id)
      ? current.filter((x) => x !== id)
      : [...current, id];
    updateField("entityIds", next);
  }

  return (
    <Modal
      open={open}
      title="Edit beat"
      onClose={onClose}
      footer={
        <>
          {draft.status !== "locked" && (
            <Button
              variant="ghost"
              onClick={() => updateField("status", "locked")}
            >
              🔒 Lock
            </Button>
          )}
          <Button variant="danger" onClick={() => onDelete(draft.id)}>
            Delete
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="accent" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="modal__body">
        <label className="field">
          <span>Title</span>
          <Input
            value={draft.title}
            onChange={(e) => updateField("title", e.target.value)}
            placeholder="The beat's title"
          />
        </label>

        <label className="field">
          <span>Type</span>
          <select
            className="field__select"
            value={draft.type}
            onChange={(e) => updateField("type", e.target.value as PlotBeatType)}
          >
            {TEMPLATE_TYPES.map((type) => (
              <option key={type} value={type}>
                {TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Act</span>
          <select
            className="field__select"
            value={draft.act}
            onChange={(e) => updateField("act", Number(e.target.value))}
          >
            {ACTS.map((a) => (
              <option key={a.n} value={a.n}>
                {a.title} — {a.subtitle}
              </option>
            ))}
          </select>
        </label>

        {chapters.length > 0 && (
          <label className="field">
            <span>Chapter</span>
            <select
              className="field__select"
              value={draft.chapterId ?? ""}
              onChange={(e) =>
                updateField("chapterId", e.target.value || undefined)
              }
            >
              <option value="">— None —</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title || "Untitled chapter"}
                </option>
              ))}
            </select>
          </label>
        )}

        {entities.length > 0 && (
          <div className="field">
            <span>Entities</span>
            <div className="plot__entity-picker">
              {entities.map((e) => {
                const selected = (draft.entityIds ?? []).includes(e.id);
                return (
                  <label key={e.id} className="plot__entity-option">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleEntity(e.id)}
                    />
                    <span>{entityLabel(e)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <label className="field">
          <span>Status</span>
          <select
            className="field__select"
            value={draft.status}
            onChange={(e) => updateField("status", e.target.value as PlotBeatStatus)}
          >
            {(["draft", "revised", "locked"] as PlotBeatStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Body</span>
          <textarea
            className="field__textarea"
            rows={6}
            value={draft.body}
            onChange={(e) => updateField("body", e.target.value)}
            placeholder="What happens in this beat?"
          />
        </label>
      </div>
    </Modal>
  );
}
