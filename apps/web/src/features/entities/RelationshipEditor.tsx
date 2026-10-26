/**
 * RelationshipEditor — editor for a character's relationships.
 *
 * Renders the current relationships (with the target entity's name), lets the
 * user add a new relationship (pick a target entity + kind + note), and remove
 * one. Emits the new relationships array via `onChange`.
 */
import type { Character, Entity, RelationshipKind } from "@pubscript/core";
import { Input } from "@pubscript/ui";
import { Select } from "@pubscript/ui";

/** All relationship kinds, in display order. */
export const RELATIONSHIP_KINDS: RelationshipKind[] = [
  "ally",
  "rival",
  "family",
  "sibling",
  "friend",
  "spouse",
  "partner",
  "mentor",
  "romantic",
  "custom",
];

const KIND_LABEL: Record<RelationshipKind, string> = {
  ally: "Ally",
  rival: "Rival",
  family: "Family",
  sibling: "Sibling",
  friend: "Friend",
  spouse: "Spouse",
  partner: "Partner",
  mentor: "Mentor",
  romantic: "Romantic",
  custom: "Custom",
};

interface RelationshipEditorProps {
  character: Character;
  /** All entities available as relationship targets. */
  entities: Entity[];
  onChange: (relationships: Character["relationships"]) => void;
}

export function RelationshipEditor({
  character,
  entities,
  onChange,
}: RelationshipEditorProps) {
  const targets = entities.filter((e) => e.id !== character.id);

  const targetName = (id: string) => {
    const e = entities.find((e) => e.id === id);
    return e ? entityLabel(e) : "(unknown)";
  };

  const remove = (targetId: string) => {
    onChange(character.relationships.filter((r) => r.targetId !== targetId));
  };

  return (
    <div className="ps-relationship-editor">
      <div className="ps-relationship-list">
        {character.relationships.length === 0 && (
          <p className="ps-relationship-empty">
            No relationships yet. Add one below to start mapping this character's
            connections.
          </p>
        )}
        {character.relationships.map((r, i) => (
          <div key={`${r.targetId}-${i}`} className="ps-relationship-item">
            <span className="ps-relationship-kind">{KIND_LABEL[r.kind] ?? r.kind}</span>
            <span className="ps-relationship-target">{targetName(r.targetId)}</span>
            {r.note ? <span className="ps-relationship-note">{r.note}</span> : null}
            <button
              type="button"
              className="ps-relationship-remove"
              aria-label="Remove relationship"
              onClick={() => remove(r.targetId)}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="ps-relationship-add">
        <Select
          className="ps-relationship-target-select"
          value=""
          options={[
            { value: "", label: "Target…" },
            ...targets.map((e) => ({ value: e.id, label: entityLabel(e) })),
          ]}
          onChange={(ev) => {
            const targetId = ev.target.value;
            onChange([...character.relationships, { targetId, kind: "ally", note: "" }]);
          }}
        />
        <Select
          className="ps-relationship-kind-select"
          value="ally"
          options={RELATIONSHIP_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          onChange={(ev) => {
            const kind = ev.target.value as RelationshipKind;
            const next = character.relationships.slice();
            const last = next[next.length - 1];
            if (last) last.kind = kind;
            onChange(next);
          }}
        />
        <Input
          className="ps-relationship-note"
          placeholder="Note (optional)"
          value={character.relationships[character.relationships.length - 1]?.note ?? ""}
          onChange={(ev) => {
            const note = ev.target.value;
            const next = character.relationships.slice();
            const last = next[next.length - 1];
            if (last) last.note = note;
            onChange(next);
          }}
        />
      </div>
    </div>
  );
}

/** Human label for an entity used as a relationship target. */
export function entityLabel(e: Entity): string {
  if ("fields" in e) return `${e.name} (${e.kind})`;
  if ("body" in e) return e.body.slice(0, 40) || "Note";
  return e.name;
}
