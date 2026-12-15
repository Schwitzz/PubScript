/**
 * Live ProseMirror Suggestion Pinning Extension (Issue #13 follow-up).
 *
 * Tracks every pending AI suggestion's exact `(from, to)` document range inside
 * ProseMirror plugin state and maps those positions through `tr.mapping` on
 * EVERY keystroke / edit transaction. This guarantees that:
 *
 *  1. Manual typing before, after, or even inside a suggestion's target phrase
 *     never loses the suggestion's spot.
 *  2. The active suggestion is rendered via a native ProseMirror inline
 *     Decoration (`ps-ai-inline-highlight`), staying 100% in sync with the DOM
 *     across all browsers and WebKit2GTK.
 *  3. Accepting a suggestion can replace the exact live `(from, to)` span even
 *     if the user already tweaked words inside the phrase.
 */
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProsemirrorNode } from "@tiptap/pm/model";

export interface PinnedSuggestionRange {
  id: string;
  from: number;
  to: number;
}

export interface SuggestionPinsState {
  pins: Map<string, { from: number; to: number }>;
  activeId: string | null;
  decorations: DecorationSet;
}

type PinAction =
  | { type: "setPins"; pins: PinnedSuggestionRange[]; activeId?: string | null }
  | { type: "mergePins"; pins: PinnedSuggestionRange[]; activeId?: string | null }
  | { type: "setActive"; activeId: string | null }
  | { type: "clear" };

export const SUGGESTION_PINS_KEY = new PluginKey<SuggestionPinsState>("pubscriptSuggestionPins");

function buildDecorations(
  doc: ProsemirrorNode,
  pins: Map<string, { from: number; to: number }>,
  activeId: string | null,
): DecorationSet {
  if (!activeId) return DecorationSet.empty;
  const range = pins.get(activeId);
  if (!range) return DecorationSet.empty;
  const maxPos = doc.content.size;
  const from = Math.max(0, Math.min(maxPos, range.from));
  const to = Math.max(from, Math.min(maxPos, range.to));
  if (to <= from) return DecorationSet.empty;
  return DecorationSet.create(doc, [
    Decoration.inline(from, to, {
      class: "ps-ai-inline-highlight",
      "data-suggestion-pin": activeId,
    }),
  ]);
}

export const SuggestionPinsExtension = Extension.create({
  name: "suggestionPins",

  addProseMirrorPlugins() {
    return [
      new Plugin<SuggestionPinsState>({
        key: SUGGESTION_PINS_KEY,
        state: {
          init: () => ({
            pins: new Map(),
            activeId: null,
            decorations: DecorationSet.empty,
          }),
          apply(tr, prev, _oldState, newState) {
            const action = tr.getMeta(SUGGESTION_PINS_KEY) as PinAction | undefined;
            if (action) {
              if (action.type === "clear") {
                return {
                  pins: new Map(),
                  activeId: null,
                  decorations: DecorationSet.empty,
                };
              }
              if (action.type === "setPins") {
                const nextPins = new Map<string, { from: number; to: number }>();
                for (const p of action.pins) {
                  nextPins.set(p.id, { from: p.from, to: p.to });
                }
                const activeId =
                  action.activeId !== undefined ? action.activeId : prev.activeId;
                return {
                  pins: nextPins,
                  activeId,
                  decorations: buildDecorations(newState.doc, nextPins, activeId),
                };
              }
              if (action.type === "mergePins") {
                const nextPins = new Map(prev.pins);
                for (const p of action.pins) {
                  nextPins.set(p.id, { from: p.from, to: p.to });
                }
                const activeId =
                  action.activeId !== undefined ? action.activeId : prev.activeId;
                return {
                  pins: nextPins,
                  activeId,
                  decorations: buildDecorations(newState.doc, nextPins, activeId),
                };
              }
              if (action.type === "setActive") {
                return {
                  pins: prev.pins,
                  activeId: action.activeId,
                  decorations: buildDecorations(newState.doc, prev.pins, action.activeId),
                };
              }
            }

            if (!tr.docChanged || prev.pins.size === 0) {
              return prev;
            }

            // Map every tracked pin through ProseMirror's step mapping so live
            // typing before, after, or inside a target phrase keeps it pinned.
            const maxPos = newState.doc.content.size;
            const mappedPins = new Map<string, { from: number; to: number }>();
            for (const [id, range] of prev.pins.entries()) {
              const mappedFrom = Math.max(0, Math.min(maxPos, tr.mapping.map(range.from, 1)));
              const mappedTo = Math.max(
                mappedFrom,
                Math.min(maxPos, tr.mapping.map(range.to, -1)),
              );
              mappedPins.set(id, { from: mappedFrom, to: mappedTo });
            }

            return {
              pins: mappedPins,
              activeId: prev.activeId,
              decorations: buildDecorations(newState.doc, mappedPins, prev.activeId),
            };
          },
        },
        props: {
          decorations(state) {
            return SUGGESTION_PINS_KEY.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

/** Replace all pinned suggestion ranges for the currently mounted document. */
export function setSuggestionPins(
  editor: Editor | null,
  pins: PinnedSuggestionRange[],
  activeId?: string | null,
): void {
  if (!editor || editor.isDestroyed) return;
  const tr = editor.state.tr.setMeta(SUGGESTION_PINS_KEY, {
    type: "setPins",
    pins,
    ...(activeId !== undefined ? { activeId } : {}),
  } satisfies PinAction);
  tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
}

/** Update which pinned suggestion is actively highlighted without resetting mapped positions. */
export function setActiveSuggestionPin(editor: Editor | null, activeId: string | null): void {
  if (!editor || editor.isDestroyed) return;
  const tr = editor.state.tr.setMeta(SUGGESTION_PINS_KEY, {
    type: "setActive",
    activeId,
  } satisfies PinAction);
  tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
}

/** Clear all suggestion pins and inline decorations. */
export function clearSuggestionPins(editor: Editor | null): void {
  if (!editor || editor.isDestroyed) return;
  const tr = editor.state.tr.setMeta(SUGGESTION_PINS_KEY, {
    type: "clear",
  } satisfies PinAction);
  tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
}

/** Read the current live mapped `(from, to)` position of a pinned suggestion. */
export function getSuggestionPin(
  editor: Editor | null,
  id: string,
): { from: number; to: number } | null {
  if (!editor || editor.isDestroyed) return null;
  const st = SUGGESTION_PINS_KEY.getState(editor.state);
  return st?.pins.get(id) ?? null;
}

/** Read all currently tracked suggestion pins. */
export function getAllSuggestionPins(
  editor: Editor | null,
): Map<string, { from: number; to: number }> {
  if (!editor || editor.isDestroyed) return new Map();
  const st = SUGGESTION_PINS_KEY.getState(editor.state);
  return st ? new Map(st.pins) : new Map();
}

/**
 * Extract plain text + exact ProseMirror doc position for each character in a
 * top-level block node (handling nested paragraphs/list items and hard breaks).
 */
export function extractBlockTextWithPositions(
  block: ProsemirrorNode,
  blockStart: number,
): { text: string; positions: number[] } {
  let text = "";
  const positions: number[] = [];

  block.descendants((node, pos) => {
    if (node.isText && node.text) {
      const absStart = blockStart + 1 + pos;
      for (let i = 0; i < node.text.length; i++) {
        text += node.text[i];
        positions.push(absStart + i);
      }
      return false;
    }
    if (node.type.name === "hardBreak") {
      text += " ";
      positions.push(blockStart + 1 + pos);
      return false;
    }
    if (
      (node.type.name === "paragraph" || node.type.name === "listItem") &&
      text.length > 0 &&
      !/\s$/.test(text)
    ) {
      text += " ";
      positions.push(blockStart + 1 + pos);
    }
    return true;
  });

  return { text, positions };
}

/**
 * Convert a `(matchIndex, matchLength)` inside `extractBlockTextWithPositions`'s
 * `text` back to exact ProseMirror `(from, to)` document positions.
 */
export function matchSpanToDocRange(
  positions: number[],
  matchIndex: number,
  matchLength: number,
): { from: number; to: number } | null {
  if (matchLength <= 0 || matchIndex < 0 || matchIndex >= positions.length) return null;
  const endIdx = Math.min(positions.length - 1, matchIndex + matchLength - 1);
  const from = positions[matchIndex];
  const lastPos = positions[endIdx];
  if (from === undefined || lastPos === undefined) return null;
  return { from, to: lastPos + 1 };
}
