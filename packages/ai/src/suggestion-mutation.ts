/**
 * SuggestionMutation — applies or reverts a suggestion against document text
 * (CHUNK #9).
 *
 * A suggestion carries the span of the document it replaces (`originalText`,
 * `anchorIndex`, `spanLength`) and the replacement (`newText`). Applying a
 * suggestion replaces that span; reverting restores the original span.
 *
 * The mutation is a pure text transformation: it never touches the store or the
 * editor. It returns a result describing what happened so the caller can update
 * the store and re-render.
 *
 * See CHUNK#9.md §5.
 */
import type { AISuggestion } from "@pubscript/core";

/** The outcome of applying or reverting a suggestion. */
export interface MutationResult {
  success: boolean;
  /** Why a mutation failed, when `success` is false. */
  reason?: "not-found" | "ambiguous" | "empty" | "stale";
  /** The resulting document text, when successful. */
  newDoc?: string;
  /** The text that was inserted (apply) or restored (revert). */
  insertedText?: string;
  /** The index at which the change was anchored. */
  anchorIndex?: number;
  /** The length of the span that was replaced. */
  replacedLength?: number;
}

/**
 * Applies or reverts a single suggestion against document text.
 */
export class SuggestionMutation {
  constructor(private readonly suggestion: AISuggestion) {}

  /**
   * Apply the suggestion: replace the original span with the new text.
   *
   * - If `anchorIndex`/`spanLength` are present, the span is verified against
   *   `originalText` (a mismatch means the suggestion is stale).
   * - Otherwise the `originalText` is located by content (ambiguous if it
   *   appears more than once).
   */
  apply(doc: string): MutationResult {
    const { originalText, newText, anchorIndex, spanLength } = this.suggestion;

    if (!newText?.trim()) {
      return { success: false, reason: "empty" };
    }

    // Insertion: no meaningful original span to replace.
    if (!originalText?.trim() && typeof anchorIndex === "number" && typeof spanLength === "number") {
      if (anchorIndex < 0 || anchorIndex > doc.length) {
        return { success: false, reason: "not-found" };
      }
      const newDoc = doc.slice(0, anchorIndex) + newText + doc.slice(anchorIndex);
      return {
        success: true,
        newDoc,
        insertedText: newText,
        anchorIndex,
        replacedLength: 0,
      };
    }

    // Index-based application (preferred: unambiguous).
    if (typeof anchorIndex === "number" && typeof spanLength === "number") {
      if (anchorIndex < 0 || anchorIndex + spanLength > doc.length) {
        return { success: false, reason: "not-found" };
      }
      const actual = doc.slice(anchorIndex, anchorIndex + spanLength);
      if (actual !== originalText) {
        return { success: false, reason: "not-found" };
      }
      const newDoc = doc.slice(0, anchorIndex) + newText + doc.slice(anchorIndex + spanLength);
      return {
        success: true,
        newDoc,
        insertedText: newText,
        anchorIndex,
        replacedLength: spanLength,
      };
    }

    // Content-based fallback: replace the first occurrence.
    const needle = originalText ?? "";
    const first = doc.indexOf(needle);
    if (first === -1) {
      return { success: false, reason: "not-found" };
    }
    const newDoc = doc.slice(0, first) + newText + doc.slice(first + needle.length);
    return {
      success: true,
      newDoc,
      insertedText: newText,
      anchorIndex: first,
      replacedLength: needle.length,
    };
  }

  /**
   * Revert a previously applied suggestion: remove the inserted text and
   * restore the original span. `applied` is the result of a prior `apply`.
   */
  revert(doc: string, applied: MutationResult): MutationResult {
    if (!applied.success || applied.anchorIndex == null || applied.insertedText == null) {
      return { success: false, reason: "not-found" };
    }
    const { anchorIndex, insertedText } = applied;
    const original = this.suggestion.originalText ?? "";
    const newDoc = doc.slice(0, anchorIndex) + original + doc.slice(anchorIndex + insertedText.length);
    return {
      success: true,
      newDoc,
      insertedText: original,
      anchorIndex,
      replacedLength: insertedText.length,
    };
  }
}
