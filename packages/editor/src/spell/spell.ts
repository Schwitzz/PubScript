/**
 * Spellcheck core logic — framework-agnostic and pure.
 *
 * The heavy lifting (loading hunspell dictionaries, instantiating WASM) lives
 * in `hunspell-engine.ts`. This module owns only the algorithm that scans a
 * string for words and asks a caller-supplied checker whether each word is
 * spelled correctly. Keeping it pure means the offset math and result shaping
 * are covered by unit tests without spinning up WASM or a browser.
 */

/** A suggested correction for a misspelled word. */
export interface SpellCandidate {
  /** The candidate spelling. */
  word: string;
  /** Confidence weight assigned by the engine (higher = better). */
  weight?: number;
}

/** A single misspelling with its offset into the checked text. */
export interface SpellError {
  /** Zero-based offset of the word within the checked text. */
  offset: number;
  /** Character length of the misspelled word. */
  length: number;
  /** The offending word, exactly as it appeared. */
  word: string;
  /** Suggested corrections, best first. */
  candidates: SpellCandidate[];
}

/**
 * Returns candidates for a word, or `null` when the word is accepted.
 * `null` = correct; a non-empty array = misspelled with suggestions;
 * an empty array = misspelled with no suggestions.
 */
export type WordChecker = (word: string) => SpellCandidate[] | null;

/**
 * Words are runs of letters with internal single apostrophes or hyphens.
 * Avoids capturing double hyphens (`--`) as one word and strips leading/trailing
 * apostrophes or hyphens so single-quoted dialogue (`'Hello,'`) and plural
 * possessives (`characters'`) never produce false positives.
 */
const WORD_RE = /\p{L}+(?:['’-]\p{L}+)*/gu;

export interface FindSpellErrorsOptions {
  /** Skip tokens shorter than this many characters (default 2). */
  minWordLength?: number;
}

/**
 * Scan `text` for words and report the ones the checker rejects.
 *
 * Offsets are measured from the start of `text`, so a consumer can map them
 * back onto a document node. The checker is invoked once per unique word.
 */
export function findSpellErrors(
  text: string,
  checker: WordChecker,
  options: FindSpellErrorsOptions = {},
): SpellError[] {
  const minWordLength = options.minWordLength ?? 2;
  const errors: SpellError[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(WORD_RE)) {
    const word = match[0];
    if (word.length < minWordLength) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    const candidates = checker(word);
    if (candidates) {
      errors.push({
        offset: match.index,
        length: word.length,
        word,
        candidates,
      });
    }
  }
  return errors;
}

/**
 * A spellcheck engine. Implementations load their dictionaries lazily and
 * return misspellings for a block of text.
 */
export interface SpellEngine {
  /** Load dictionaries / warm up. Called lazily before the first check. */
  init?(): Promise<void>;
  /** Check a block of text and return misspellings. */
  check(text: string): Promise<SpellError[]>;
}
