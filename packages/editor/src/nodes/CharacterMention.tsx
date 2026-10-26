import { Node } from "@tiptap/core";
import { CHARACTER_MENTION, colorAttribute } from "../constants.js";

/**
 * Character mention — an inline atom linking to a character entity.
 * Attributes: `entityId` (character id) and `label` (display name). Inline in HTML
 * as `<span class="mention mention-character" data-id="...">@Name</span>`.
 */
export const CharacterMention = Node.create({
  name: CHARACTER_MENTION,
  group: "inline",
  atom: true,
  inline: true,

  addAttributes() {
    return {
      entityId: {
        default: null,
        isRequired: true,
        parseHTML: (element) => element.getAttribute("data-id"),
        renderHTML: (attributes) => ({ "data-id": attributes.entityId }),
      },
      label: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-label") ?? element.textContent ?? "",
        renderHTML: (attributes) => ({ "data-label": attributes.label }),
      },
      ...colorAttribute(),
    };
  },

  parseHTML() {
    return [{ tag: "span.mention-character" }];
  },

  renderHTML({ node }) {
    return [
      "span",
      { class: "mention mention-character", "data-id": node.attrs.entityId, "data-label": node.attrs.label },
      "@",
      node.attrs.label ?? node.attrs.entityId,
    ];
  },
});

export default CharacterMention;
