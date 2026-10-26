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

import { Editor as TipTapEditor, getSchema, type Content } from "@tiptap/core";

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
 * The full extension list, registered once. Order matters: base kits first,
 * then text styling, then PubScript nodes.
 */
export const pubScriptExtensions = [
  StarterKit,
  TextStyle.extend({
    addAttributes: colorAttribute,
  }),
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
