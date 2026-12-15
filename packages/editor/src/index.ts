/**
 * PubScript editor package — the TipTap 3 editor, its schema, node views, and
 * React wrapper.
 *
 * Public surface:
 *   - `createPubScriptEditor`, `pubScriptExtensions`, `PubScriptSchema` — the
 *     editor instance and its TipTap extensions.
 *   - `usePubScriptEditor`, `PubScriptEditor` — the React wrapper.
 *   - `serializeToMarkdown`, `parseMarkdown` — markdown conversion helpers.
 *   - `pubScriptShortcuts`, `cycleHeading` — keyboard shortcuts.
 *   - `throttle`, `createIdleDetector` — performance helpers.
 */
export {
  createPubScriptEditor,
  pubScriptExtensions,
  PubScriptSchema,
  SCENE_BREAK,
  FOOTNOTE,
  FOOTNOTE_AREA,
  CHARACTER_MENTION,
  SCENE_BREAK_GROUP,
  FOOTNOTE_GROUP,
  CHARACTER_MENTION_GROUP,
} from "./schema.js";

export type { PubScriptEditorHookOptions } from "./Editor.js";
export { usePubScriptEditor, createEditorInstance, emptyDecorationSource } from "./Editor.js";

export {
  SceneBreakNode,
  SceneBreakComponent,
} from "./nodes/SceneBreak.js";
export { FootnoteInline } from "./nodes/FootnoteInline.js";
export { FootnoteArea } from "./nodes/FootnoteArea.js";
export { CharacterMention } from "./nodes/CharacterMention.js";

export {
  pubScriptShortcuts,
  cycleHeading,
  type ShortcutDef,
} from "./keys.js";

export { serializeToMarkdown, parseMarkdown, markdownInputRules, markdownPasteRules } from "./markdown.js";

export { throttle, createIdleDetector } from "./perf.js";

export {
  CheckService,
  buildCheckDecorations,
  SuggestionPinsExtension,
  setSuggestionPins,
  setActiveSuggestionPin,
  clearSuggestionPins,
  getSuggestionPin,
  getAllSuggestionPins,
  extractBlockTextWithPositions,
  matchSpanToDocRange,
} from "./decorations/index.js";
export type {
  CheckServiceOptions,
  CheckResult,
  CheckCounts,
  CheckedIssue,
  BlockIssues,
  PinnedSuggestionRange,
  SuggestionPinsState,
} from "./decorations/index.js";

export { HunspellSpellEngine } from "./spell/hunspell-engine.js";
export type { SpellEngine, SpellError } from "./spell/spell.js";

export { LanguageToolEngine } from "./grammar/languagetool.js";
export { LocalGrammarEngine } from "./grammar/local-grammar.js";
export type { GrammarEngine, GrammarError } from "./grammar/grammar.js";

export { MentionAutocomplete, mentionPickerState, findMentionTrigger } from "./mention.js";
export type { MentionEntity, MentionProvider, MentionPickerState } from "./mention.js";
export { MentionPicker } from "./nodes/MentionPicker.js";

// Re-export the TipTap render surface and editor type so consumers of the
// package never import TipTap directly.
export { EditorContent } from "@tiptap/react";
export type { Editor } from "@tiptap/core";
