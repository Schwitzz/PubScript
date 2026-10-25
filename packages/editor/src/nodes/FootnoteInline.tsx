import { Node } from "@tiptap/core";
import { FOOTNOTE } from "../constants.js";

/**
 * Footnote marker — an inline atom that references a footnote by id. The
 * matching `FootnoteArea` block renders the note body. Inline in HTML as
 * `<span class="footnote" data-id="...">`.
 */
export const FootnoteInline = Node.create({
  name: FOOTNOTE,
  group: "inline",
  atom: true,
  inline: true,

  addAttributes() {
    return {
      id: {
        default: null,
        isRequired: true,
        parseHTML: (element) => element.getAttribute("data-id"),
        renderHTML: (attributes) => ({ "data-id": attributes.id }),
      },
      label: {
        default: "",
        parseHTML: (element) => element.textContent ?? "",
        renderHTML: (attributes) => (attributes.label ? {} : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span.footnote" }];
  },

  renderHTML({ node }) {
    return [
      "span",
      { class: "footnote", "data-id": node.attrs.id, "data-label": node.attrs.label },
      node.attrs.label ?? node.attrs.id,
    ];
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => false,
      Delete: () => false,
    };
  },
});

export default FootnoteInline;
