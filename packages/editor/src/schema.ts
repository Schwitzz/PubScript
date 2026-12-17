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
  InputRule,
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
import { SuggestionPinsExtension } from "./decorations/suggestion-pins.js";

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
              return {
                style: `text-align: ${attributes.textAlign}`,
                "data-text-align": attributes.textAlign,
              };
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
  addKeyboardShortcuts() {
    const presetToEm = (preset: string | undefined): string => {
      if (preset === "minimal") return "1.25em";
      if (preset === "deep") return "3.5em";
      if (preset === "standard") return "2.25em";
      return "2.25em";
    };
    const nextIndentStep = (current: string | null | undefined, preset: string | undefined): string => {
      const base = presetToEm(preset);
      if (!current || current === "0em" || current === "0px") {
        return base;
      }
      if (current === "1.25em") return "2.25em";
      if (current === "2.25em") return "3.5em";
      if (current === "3.5em") return "5em";
      return "5em";
    };
    const prevIndentStep = (current: string | null | undefined): string => {
      if (current === "5em") return "3.5em";
      if (current === "3.5em") return "2.25em";
      if (current === "2.25em") return "1.25em";
      return "0em";
    };

    return {
      Tab: ({ editor }) => {
        if (editor.isActive("listItem")) {
          editor.commands.sinkListItem("listItem");
          return true;
        }
        const { state } = editor;
        const { $from, empty } = state.selection;
        const parent = $from.parent;
        const preset =
          typeof document !== "undefined"
            ? document.documentElement.dataset.indentPreset
            : "standard";

        // At start of block (or non-collapsed selection): adjust paragraph first-line indent
        const textBefore = parent.textBetween(0, $from.parentOffset, "", "");
        if (!empty || $from.parentOffset === 0 || textBefore.trim().length === 0) {
          const curAttr = (parent.attrs as { textIndent?: string | null }).textIndent ?? null;
          const effectiveCur =
            curAttr ?? (preset && preset !== "none" ? presetToEm(preset) : "0em");
          const next = nextIndentStep(effectiveCur, preset);
          const nodeType = parent.type.name === "heading" ? "heading" : "paragraph";
          editor.commands.updateAttributes(nodeType, { textIndent: next });
          return true;
        }

        // Mid-paragraph: insert manual tab spacing without leaving the writing pane
        editor.commands.insertContent("\u00a0\u00a0\u00a0\u00a0");
        return true;
      },

      "Shift-Tab": ({ editor }) => {
        if (editor.isActive("listItem")) {
          editor.commands.liftListItem("listItem");
          return true;
        }
        const { $from } = editor.state.selection;
        const parent = $from.parent;
        const preset =
          typeof document !== "undefined"
            ? document.documentElement.dataset.indentPreset
            : "standard";
        const curAttr = (parent.attrs as { textIndent?: string | null }).textIndent ?? null;
        const effectiveCur =
          curAttr ?? (preset && preset !== "none" ? presetToEm(preset) : "0em");
        const prev = prevIndentStep(effectiveCur);
        const nodeType = parent.type.name === "heading" ? "heading" : "paragraph";
        editor.commands.updateAttributes(nodeType, { textIndent: prev });
        return true;
      },

      Backspace: ({ editor }) => {
        const { state } = editor;
        const { $from, empty } = state.selection;
        if (!empty || $from.parentOffset !== 0) return false;
        const parent = $from.parent;
        if (parent.type.name !== "paragraph") return false;
        const preset =
          typeof document !== "undefined"
            ? document.documentElement.dataset.indentPreset
            : "none";
        const curAttr = (parent.attrs as { textIndent?: string | null }).textIndent ?? null;
        const isIndented =
          (curAttr !== null && curAttr !== "0em" && curAttr !== "0px") ||
          (curAttr === null && preset !== undefined && preset !== "none");
        if (isIndented) {
          editor.commands.updateAttributes("paragraph", { textIndent: "0em" });
          return true;
        }
        return false;
      },

      Enter: ({ editor }) => {
        if (editor.isActive("listItem") || editor.isActive("codeBlock")) {
          return false;
        }
        const { state } = editor;
        const { $from, empty } = state.selection;
        const parent = $from.parent;
        const preset =
          typeof document !== "undefined"
            ? document.documentElement.dataset.indentPreset
            : "none";

        // Pressing Enter on an empty manually-indented paragraph resets it to flush-left (Word/OnlyOffice behavior)
        if (
          empty &&
          parent.type.name === "paragraph" &&
          parent.textContent.length === 0
        ) {
          const curAttr = (parent.attrs as { textIndent?: string | null }).textIndent ?? null;
          if (curAttr && curAttr !== "0em" && (!preset || preset === "none")) {
            editor.commands.updateAttributes("paragraph", { textIndent: "0em" });
            return true;
          }
        }

        // Split the block normally, then ensure the newly created paragraph gets Word/OnlyOffice indentation
        // without ever indenting centered or right-aligned lines (Issue #17).
        const prevIndent = (parent.attrs as { textIndent?: string | null }).textIndent ?? null;
        const wasHeading = parent.type.name === "heading";
        const splitOk = editor.commands.splitBlock();
        if (!splitOk) return false;

        const nextParent = editor.state.selection.$from.parent;
        const nextAlign = (nextParent.attrs as { textAlign?: string }).textAlign ?? "left";
        if (nextAlign === "center" || nextAlign === "right") {
          editor.commands.updateAttributes("paragraph", { textIndent: "0em" });
        } else if (preset && preset !== "none") {
          // Clear any explicit "0em" override carried from the previous paragraph so the new paragraph indents automatically
          editor.commands.updateAttributes("paragraph", { textIndent: null });
        } else if (!wasHeading && prevIndent && prevIndent !== "0em") {
          // In manual-tab mode, carry manual first-line indent to the next paragraph on Enter
          editor.commands.updateAttributes("paragraph", { textIndent: prevIndent });
        }
        return true;
      },
    };
  },
});

/**
 * Reliable em-dash (`--` → `—`) input rule (Issue #19).
 * Works consistently after words, spaces, quotes, and punctuation, while
 * leaving code blocks and inline code untouched.
 */
export const EmDashExtension = Extension.create({
  name: "emDash",
  addInputRules() {
    return [
      new InputRule({
        find: /--$/,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from);
          // Do not replace inside code blocks or inline code marks
          if ($from.parent.type.spec.code) return null;
          const codeMark = state.schema.marks.code;
          if (codeMark && (state.storedMarks ?? $from.marks()).some((m) => m.type === codeMark)) {
            return null;
          }
          // Skip if immediately preceded by another hyphen (e.g. after undoing into ---)
          if ($from.parentOffset > 0) {
            const charBefore = $from.parent.textBetween(
              Math.max(0, $from.parentOffset - 1),
              $from.parentOffset,
              "",
              "",
            );
            if (charBefore === "-") return null;
          }
          state.tr.insertText("\u2014", range.from, range.to);
        },
      }),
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
  EmDashExtension,
  SceneBreakNode,
  FootnoteInline,
  FootnoteArea,
  CharacterMention,
  MentionAutocomplete,
  SuggestionPinsExtension,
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
