/**
 * PubScript editor schema — all TipTap v3 extensions registered exactly once.
 *
 * Base prose comes from StarterKit (Document, Paragraph, Text, Heading 1–3,
 * Blockquote, HorizontalRule, HardBreak, Bold, Italic, Strike, Code,
 * CodeBlock). On top we layer three PubScript-specific nodes:
 *
 *   - SceneBreak   a block node rendered as a centered `***` divider.
 *   - Footnote     an inline atom that references a footnote id; the matching
 *                  FootnoteArea blocks render the note body.
 *   - CharacterMention an inline atom that links to a character entity.
 *
 * Every v3 call (`Extension.create`, `Node.create`, `Node.create` with
 * `inline: true`, `TipTapEditor.create`) is wrapped here so the rest of the app
 * never touches the raw TipTap API directly.
 */
import StarterKit from "@tiptap/starter-kit";
import { TextStyle } from "@tiptap/extension-text-style";

import {
  Editor as TipTapEditor,
  Extension,
  Mark,
  getSchema,
  mergeAttributes,
  type Content,
} from "@tiptap/core";

import SceneBreakNode from "./nodes/SceneBreak.js";
import FootnoteInline from "./nodes/FootnoteInline.js";
import FootnoteArea from "./nodes/FootnoteArea.js";
import CharacterMention from "./nodes/CharacterMention.js";
import { MentionAutocomplete } from "./mention.js";

import {
  SCENE_BREAK,
  FOOTNOTE,
  FOOTNOTE_AREA,
  CHARACTER_MENTION,
  SCENE_BREAK_GROUP,
  FOOTNOTE_GROUP,
  CHARACTER_MENTION_GROUP,
  MentionAttrs,
  colorAttribute,
} from "./constants.js";

/**
 * Inline highlight mark (`<mark class="ps-mark-highlight">`).
 */
export const HighlightMark = Mark.create({
  name: "highlight",
  parseHTML() {
    return [{ tag: "mark" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["mark", mergeAttributes({ class: "ps-mark-highlight" }, HTMLAttributes), 0];
  },
});

/**
 * Inline superscript mark (`<sup>`).
 */
export const SuperscriptMark = Mark.create({
  name: "superscript",
  excludes: "subscript",
  parseHTML() {
    return [{ tag: "sup" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["sup", HTMLAttributes, 0];
  },
});

/**
 * Inline subscript mark (`<sub>`).
 */
export const SubscriptMark = Mark.create({
  name: "subscript",
  excludes: "superscript",
  parseHTML() {
    return [{ tag: "sub" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["sub", HTMLAttributes, 0];
  },
});

/**
 * Block-level text alignment extension (`left` | `center` | `right` | `justify`)
 * applied to paragraphs, headings, and blockquotes.
 */
export const TextAlignExtension = Extension.create({
  name: "textAlign",
  addGlobalAttributes() {
    return [
      {
        types: ["heading", "paragraph", "blockquote"],
        attributes: {
          textAlign: {
            default: "left",
            parseHTML: (element: HTMLElement) => element.style.textAlign || "left",
            renderHTML: (attributes: { textAlign?: string }) => {
              if (!attributes.textAlign || attributes.textAlign === "left") {
                return {};
              }
              return { style: `text-align: ${attributes.textAlign}` };
            },
          },
          lineHeight: {
            default: null,
            parseHTML: (element: HTMLElement) => element.style.lineHeight || null,
            renderHTML: (attributes: { lineHeight?: string | null }) => {
              if (!attributes.lineHeight) return {};
              return { style: `line-height: ${attributes.lineHeight}` };
            },
          },
          textIndent: {
            default: null,
            parseHTML: (element: HTMLElement) => element.style.textIndent || null,
            renderHTML: (attributes: { textIndent?: string | null }) => {
              if (!attributes.textIndent) return {};
              return { style: `text-indent: ${attributes.textIndent}` };
            },
          },
        },
      },
    ];
  },
});

/**
 * The full extension list, registered once. Order matters: base kits first,
 * then text styling, then PubScript nodes.
 */
export const pubScriptExtensions = [
  StarterKit,
  TextStyle.extend({
    addAttributes() {
      return {
        ...colorAttribute(),
        fontFamily: {
          default: null,
          parseHTML: (element: HTMLElement) => element.style.fontFamily || null,
          renderHTML: (attributes: { fontFamily?: string | null }) =>
            attributes.fontFamily ? { style: `font-family: ${attributes.fontFamily}` } : {},
        },
        fontSize: {
          default: null,
          parseHTML: (element: HTMLElement) => element.style.fontSize || null,
          renderHTML: (attributes: { fontSize?: string | null }) =>
            attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {},
        },
      };
    },
  }),
  HighlightMark,
  SuperscriptMark,
  SubscriptMark,
  TextAlignExtension,
  SceneBreakNode,
  FootnoteInline,
  FootnoteArea,
  CharacterMention,
  MentionAutocomplete,
];

/**
 * The resolved ProseMirror schema for the PubScript editor. Built once from
 * `pubScriptExtensions` via TipTap's `getSchema` helper so the schema can be
 * shared (e.g. for serialization) without constructing a live editor.
 */
export const PubScriptSchema = getSchema(pubScriptExtensions);

export interface PubScriptEditorOptions {
  editor?: TipTapEditor;
  editable?: boolean;
  extensions?: typeof pubScriptExtensions;
  /** Initial document content (ProseMirror JSON or HTML string). */
  content?: Content;
}

/**
 * Create the PubScript editor. Accepts an existing `editor` instance so the
 * headless instance can be shared across React components (avoids re-creating
 * the ProseMirror state on every render).
 */
export function createPubScriptEditor(options: PubScriptEditorOptions = {}): TipTapEditor {
  const { editor, editable = true, extensions = pubScriptExtensions, content } = options;

  if (editor) {
    editor.setEditable(editable);
    return editor;
  }

  return new TipTapEditor({
    editable,
    extensions,
    content: content ?? `
      <h1>Untitled Chapter</h1>
      <p>Begin your scene here.</p>
    `,
    editorProps: {
      attributes: {
        class: "ps-editor-content",
      },
    },
  })!;
}

/**
 * Helper used by the React wrapper to build an editor instance.
 */
export type { TipTapEditor };

export type { MentionAttrs };
export {
  SCENE_BREAK,
  FOOTNOTE,
  FOOTNOTE_AREA,
  CHARACTER_MENTION,
  SCENE_BREAK_GROUP,
  FOOTNOTE_GROUP,
  CHARACTER_MENTION_GROUP,
  colorAttribute,
};
