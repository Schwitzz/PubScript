import { Node } from "@tiptap/core";
import { FOOTNOTE_AREA } from "../constants.js";

/**
 * Footnote area — a block node that renders a footnote body. Linked to its
 * inline marker by the shared `id`. Inline in HTML as
 * `<aside class="footnote-area" data-id="...">`.
 */
export const FootnoteArea = Node.create({
  name: FOOTNOTE_AREA,
  group: "block footnoteArea",
  content: "(paragraph | blockquote)+",
  defining: true,

  addAttributes() {
    return {
      id: {
        default: null,
        isRequired: true,
        parseHTML: (element) => element.getAttribute("data-id"),
        renderHTML: (attributes) => ({ "data-id": attributes.id }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "aside.footnote-area" }];
  },

  renderHTML({ node }) {
    return [
      "aside",
      { class: "footnote-area", "data-id": node.attrs.id },
      ["p", { class: "footnote-number" }, `#${node.attrs.id}`],
      ["div", { class: "footnote-body" }, 0],
    ];
  },

  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) => {
        const { from } = editor.state.selection;
        // Move cursor out of the footnote area when empty/backspacing at start.
        if (from === editor.state.doc.resolve(from).parentOffset) {
          return false;
        }
        return false;
      },
    };
  },
});

export default FootnoteArea;
