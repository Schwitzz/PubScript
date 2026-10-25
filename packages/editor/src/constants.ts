/**
 * PubScript editor constants and shared attribute definitions.
 *
 * Kept in a standalone module so the TipTap node definitions (which are
 * evaluated at import time) never import back into `schema.ts`. Importing the
 * node-name constants from `schema.ts` would create a circular dependency:
 * `schema.ts` loads the nodes to build the schema, and the nodes read the
 * constants before `schema.ts` has finished initializing — leaving the node
 * `name` as `undefined`.
 */

// Node names.
export const SCENE_BREAK = "sceneBreak";
export const FOOTNOTE = "footnote";
export const FOOTNOTE_AREA = "footnoteArea";
export const CHARACTER_MENTION = "characterMention";

// Custom ProseMirror groups. These let content expressions and other
// extensions reference the PubScript nodes as a set without depending on their
// base `block`/`inline` membership.
export const SCENE_BREAK_GROUP = "sceneBreak";
export const FOOTNOTE_GROUP = "footnote";
export const CHARACTER_MENTION_GROUP = "characterMention";

export interface MentionAttrs {
  id: string;
  label: string;
}

/**
 * The `color` attribute shared by text and character mentions. Parses an RGB
 * inline style to a hex string on input and writes it back on output. Kept as
 * a factory so both the TextStyle mark and the CharacterMention node can spread
 * the exact same definition.
 */
export function colorAttribute() {
  return {
    color: {
      default: null,
      parseHTML: (element: HTMLElement) =>
        element.style.color?.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
          ? `#${[1, 2, 3]
              .map(
                (i) =>
                  parseInt(
                    element.style.color.slice(i * 2 + 4, i * 2 + 6) ?? "0",
                  )
                    .toString(16)
                    .padStart(2, "0"),
              )
              .join("")}`
          : element.style.color ?? null,
      renderHTML: (attributes: { color: string | null }) =>
        attributes.color ? { style: `color:${attributes.color}` } : {},
    },
  };
}
