/**
 * The entity field registry — single source of truth that drives both the
 * generic entity editor (Chunk 4) and the server's validation. Adding a field
 * to a kind here makes it appear in the UI with no per-entity code.
 */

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
