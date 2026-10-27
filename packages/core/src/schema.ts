/**
 * The entity field registry — single source of truth that drives both the
 * generic entity editor (Chunk 4) and the server's validation. Adding a field
 * to a kind here makes it appear in the UI with no per-entity code.
 */

import type { PlotBeat, PlotBeatType as PlotBeatTypeRef } from "./types.js";

export type FieldType = "text" | "textarea" | "select" | "list" | "link";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  /** Required for `select` and `link`. */
  options?: string[];
  /** Human-readable description shown under the field. */
  hint?: string;
}

export interface EntityKindDef {
  kind: string;
  label: string;
  fields: FieldDef[];
}

export const ENTITY_FIELDS: Record<string, EntityKindDef> = {
  character: {
    kind: "character",
    label: "Character",
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "role", label: "Role", type: "select", options: ["protagonist", "antagonist", "supporting", "minor", "narrator"] },
      { key: "status", label: "Status", type: "select", options: ["active", "inactive", "dead", "unseen"] },
      { key: "home", label: "Home", type: "link", hint: "linked location" },
      { key: "bio", label: "Bio", type: "textarea" },
      { key: "appearance", label: "Appearance", type: "textarea" },
      { key: "voice", label: "Voice", type: "textarea" },
      { key: "arc", label: "Arc", type: "textarea" },
      { key: "tags", label: "Tags", type: "list" },
    ],
  },
  location: {
    kind: "location",
    label: "Location",
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "region", label: "Region", type: "text" },
      { key: "climate", label: "Climate", type: "text" },
      { key: "keyPeople", label: "Key People", type: "list" },
      { key: "description", label: "Description", type: "textarea" },
    ],
  },
  faction: {
    kind: "faction",
    label: "Faction",
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "goals", label: "Goals", type: "textarea" },
      { key: "rivals", label: "Rivals", type: "list" },
      { key: "allies", label: "Allies", type: "list" },
      { key: "description", label: "Description", type: "textarea" },
    ],
  },
  item: {
    kind: "item",
    label: "Item",
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "origin", label: "Origin", type: "textarea" },
      { key: "powers", label: "Powers", type: "list" },
      { key: "holder", label: "Holder", type: "text" },
    ],
  },
  glossary: {
    kind: "glossary",
    label: "Glossary",
    fields: [
      { key: "name", label: "Term", type: "text" },
      { key: "definition", label: "Definition", type: "textarea" },
    ],
  },
  system: {
    kind: "system",
    label: "System",
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "rules", label: "Rules", type: "textarea" },
      { key: "limitations", label: "Limitations", type: "textarea" },
    ],
  },
  note: {
    kind: "note",
    label: "Note",
    fields: [
      { key: "body", label: "Body", type: "textarea" },
      { key: "tags", label: "Tags", type: "list" },
    ],
  },
};

/** All entity kinds, in display order. */
export const ENTITY_KINDS = Object.keys(ENTITY_FIELDS);

/**
 * Plot beat types with their palette labels, timeline colours and a short
 * description shown on the beat board. See CHUNK #5 step 1.
 */
export const PLOT_BEAT_TYPES = {
  setup: { label: "Setup", color: "#0f766e", description: "The world, the status quo." },
  conflict: { label: "Conflict", color: "#b45309", description: "What gets in the way." },
  turn: { label: "Turn", color: "#7c3aed", description: "A change of direction." },
  climax: { label: "Climax", color: "#be123c", description: "The turning point of the story." },
  resolution: { label: "Resolution", color: "#15803d", description: "The new normal." },
  scene: { label: "Scene", color: "#0891b2", description: "A discrete scene beat." },
  note: { label: "Note", color: "#475569", description: "A freeform note." },
} as const;

// `PlotBeatType` is defined once in types.ts; re-exported here for convenience
// so callers can import it from the schema module.
type PlotBeatType = PlotBeatTypeRef;

/**
 * Create a plot beat with sensible defaults and timestamps.
 *
 * @param id       Stable id (ulid).
 * @param projectId Owning project.
 * @param title    Beat title.
 * @param act      Act number (1-based).
 * @param type     Structural type (defaults to `note`).
 * @param order    Order within the act (0-based).
 * @param body     Optional body.
 * @param chapterId Optional linked chapter id.
 */
export function createPlotBeat(
  id: string,
  projectId: string,
  title: string,
  act: number,
  type: PlotBeatType = "note",
  order = 0,
  body = "",
  chapterId?: string,
  status: "draft" | "revised" | "locked" = "draft",
): PlotBeat {
  const now = new Date().toISOString();
  return {
    id,
    projectId,
    title,
    body,
    act,
    type,
    order,
    status,
    ...(chapterId ? { chapterId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Group beats by act and return an ordered map: act number → beats.
 * Beats are sorted by `order` within each act.
 */
export function beatsByAct(beats: PlotBeat[]): Map<number, PlotBeat[]> {
  const map = new Map<number, PlotBeat[]>();
  for (const beat of beats) {
    const list = map.get(beat.act) ?? [];
    list.push(beat);
    map.set(beat.act, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.order - b.order);
  }
  return map;
}
