/**
 * Decoration building for spell/grammar results.
 *
 * Maps text offsets (relative to a block node) onto ProseMirror document
 * positions and wraps the flagged spans in inline decorations. The outer set is
 * left empty so consumers can layer cursor/selection decorations on top; the
 * inner set carries the red/blue underlines rendered beneath the text.
 *
 * Block text is assembled from a walk over the node's inline children using a
 * rare separator (U+0004) between inline nodes. This preserves word boundaries
 * across marked text while keeping the assembled string in lockstep with the
 * recorded `docPositions` map, so a spell/grammar offset resolves to the exact
 * document character.
 */
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorState } from "@tiptap/pm/state";
import type { Node as ProsemirrorNode } from "@tiptap/pm/model";
import type { SpellError } from "../spell/spell.js";
import type { GrammarError } from "../grammar/grammar.js";

/** Separator inserted between inline nodes when assembling block text. */
const SEP = "\uE001";
/** Sentinel doc position marking a separator character in `docPositions`. */
const SEP_POS = -1;

/** A flagged span with its position resolved to the document. */
export interface CheckedIssue {
  /** Stable id: `${kind}:${from}:${to}`. */
  id: string;
  kind: "spelling" | "grammar";
  /** Start position in the document. */
  from: number;
  /** End position in the document. */
  to: number;
  /** The flagged text. */
  text: string;
  /** Suggested replacements (spell candidates or grammar fixes). */
  replacements: string[];
  /** Grammar explanation, when this is a grammar issue. */
  message?: string;
}

/** Issues grouped by the block node they belong to. */
export interface BlockIssues {
  /** The block node itself. */
  node: ProsemirrorNode;
  /** Position of the block node in the document. */
  blockStart: number;
  /** Assembled text of the block (offsets used by engines are relative to this). */
  text: string;
  spell: SpellError[];
  grammar: GrammarError[];
}

/**
 * Assemble a block's text and record, per character, its absolute document
 * position. Separator characters get the {@link SEP_POS} sentinel so callers
 * can skip them when resolving an offset.
 */
export function collectBlock(block: ProsemirrorNode, blockStart: number): {
  text: string;
  docPositions: number[];
} {
  let text = "";
  const docPositions: number[] = [];
  block.forEach((child, childPos) => {
    if (child.isText && child.text) {
      const absStart = blockStart + 1 + childPos;
      for (let i = 0; i < child.text.length; i++) {
        text += child.text[i];
        docPositions.push(absStart + i);
      }
      text += SEP;
      docPositions.push(SEP_POS);
    }
  });
  return { text, docPositions };
}

/**
 * Resolve a text offset within `block` to an absolute document position.
 * `blockStart` is the position of the block node; its inline content begins at
 * `blockStart + 1`.
 */
export function textOffsetToDocPos(
  block: ProsemirrorNode,
  blockStart: number,
  offset: number,
): number {
  const { docPositions } = collectBlock(block, blockStart);
  return resolveOffset(docPositions, offset);
}

/** Map an index into the assembled block text to a document position. */
function resolveOffset(docPositions: number[], offset: number): number {
  if (offset < 0 || offset >= docPositions.length) {
    // Clamp to the last real position (end of block).
    for (let i = docPositions.length - 1; i >= 0; i--) {
      if (docPositions[i] !== SEP_POS) return docPositions[i] ?? 0;
    }
    return 0;
  }
  const at = docPositions[offset];
  if (at !== SEP_POS) return at ?? 0;
  // Offset lands on a separator: snap to the following real character, or the
  // preceding one if the separator is trailing.
  for (let i = offset; i < docPositions.length; i++) {
    if (docPositions[i] !== SEP_POS) return docPositions[i] ?? 0;
  }
  for (let i = offset - 1; i >= 0; i--) {
    if (docPositions[i] !== SEP_POS) return (docPositions[i] ?? 0) + 1;
  }
  return 0;
}

/** Resolve a `[offset, offset+length)` span to `[from, to)` document positions. */
function resolveSpan(docPositions: number[], offset: number, length: number): { from: number; to: number } {
  const from = resolveOffset(docPositions, offset);
  const end = resolveOffset(docPositions, offset + length - 1);
  return { from, to: end + 1 };
}

const SPELL_CLASS = "ps-spell-deco";
const GRAMMAR_CLASS = "ps-grammar-deco";

/**
 * Build a decoration set from block-grouped issues. Each flagged span becomes
 * an inline range decoration; the class encodes the kind so CSS can style it.
 */
export function buildCheckDecorations(
  state: EditorState,
  blocks: BlockIssues[],
  ignored?: Set<string>,
): DecorationSet {
  const decos: Decoration[] = [];
  for (const block of blocks) {
    const { docPositions } = collectBlock(block.node, block.blockStart);
    for (const error of block.spell) {
      const { from, to } = resolveSpan(docPositions, error.offset, error.length);
      if (ignored?.has(`spelling:${from}:${to}`)) continue;
      decos.push(Decoration.inline(clampPos(state, from), clampPos(state, to), { class: SPELL_CLASS }));
    }
    for (const error of block.grammar) {
      const { from, to } = resolveSpan(docPositions, error.offset, error.length);
      if (ignored?.has(`grammar:${from}:${to}`)) continue;
      decos.push(Decoration.inline(clampPos(state, from), clampPos(state, to), { class: GRAMMAR_CLASS }));
    }
  }
  return DecorationSet.create(state.doc, decos);
}

/**
 * Resolve block-grouped issues into flat, position-resolved {@link CheckedIssue}s
 * for the UI (counts, suggestion list, apply/ignore actions).
 */
export function toCheckedIssues(blocks: BlockIssues[]): CheckedIssue[] {
  const issues: CheckedIssue[] = [];
  for (const block of blocks) {
    const { text } = block;
    for (const error of block.spell) {
      const { from, to } = resolveSpan(collectBlock(block.node, block.blockStart).docPositions, error.offset, error.length);
      issues.push({
        id: `spelling:${from}:${to}`,
        kind: "spelling",
        from,
        to,
        text: error.word,
        replacements: error.candidates.map((c) => c.word),
      });
    }
    for (const error of block.grammar) {
      const { from, to } = resolveSpan(collectBlock(block.node, block.blockStart).docPositions, error.offset, error.length);
      const raw = text.slice(error.offset, error.offset + error.length).replace(new RegExp(SEP, "g"), " ");
      issues.push({
        id: `grammar:${from}:${to}`,
        kind: "grammar",
        from,
        to,
        text: raw,
        replacements: error.replacements,
        message: error.message,
      });
    }
  }
  return issues;
}

/** Clamp a computed position into the valid range of the document. */
function clampPos(state: EditorState, pos: number): number {
  return Math.max(1, Math.min(pos, state.doc.nodeSize - 1));
}
