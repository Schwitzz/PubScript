/**
 * hunspell-WASM spellcheck engine.
 *
 * Wraps `hunspell-wasm` (a WASM port of hunspell) behind the framework-agnostic
 * {@link SpellEngine} interface. The dictionary is supplied as strings so the
 * engine works identically in the browser and in node tests — no network,
 * filesystem, or browser-only APIs are required to construct or use it.
 */
import { createHunspellFromStrings, type Hunspell } from "hunspell-wasm";
import {
  findSpellErrors,
  type SpellCandidate,
  type SpellError,
  type SpellEngine,
} from "./spell.js";

/** A hunspell dictionary expressed as source strings (no network / files). */
export interface HunspellDictSource {
  /** The `.aff` affix-file contents. */
  aff: string;
  /** The `.dic` dictionary contents. */
  dic: string;
}

/**
 * Default English (US) dictionary, base64-encoded and bundled in
 * `dictionaries/en-us.ts` so spellcheck works offline. Decoded on demand.
 */
import { EN_US_AFF, EN_US_DIC } from "./dictionaries/en-us.js";

/** Convert a hunspell suggestion list into the shared {@link SpellCandidate} shape. */
function toCandidates(suggestions: string[]): SpellCandidate[] {
  return suggestions.map((word, index) => ({ word, weight: suggestions.length - index }));
}

/**
 * Spellcheck engine backed by hunspell-WASM.
 *
 * The dictionary is loaded once, lazily, on the first {@link check}. Subsequent
 * calls reuse the loaded instance.
 */
export class HunspellSpellEngine implements SpellEngine {
  private source: HunspellDictSource;
  private engine: Hunspell | null = null;
  private loading: Promise<Hunspell> | null = null;

  constructor(source: HunspellDictSource = { aff: EN_US_AFF, dic: EN_US_DIC }) {
    this.source = source;
  }

  /** Lazily instantiate the underlying hunspell instance. */
  private async load(): Promise<Hunspell> {
    if (this.engine) return this.engine;
    if (this.loading) return this.loading;
    this.loading = createHunspellFromStrings(this.source.aff, this.source.dic).then(
      (instance) => {
        this.engine = instance;
        return instance;
      },
    );
    return this.loading;
  }

  async init(): Promise<void> {
    await this.load();
  }

  /** Add a word to the in-memory dictionary so it is no longer flagged. */
  addWord(word: string): void {
    if (!this.engine) return;
    this.engine.addWord(word);
  }

  async check(text: string): Promise<SpellError[]> {
    const instance = await this.load();
    return findSpellErrors(text, (word) => {
      if (!instance) return null;
      return instance.testSpelling(word) ? null : toCandidates(instance.getSpellingSuggestions(word));
    });
  }

  /** Release the WASM instance. */
  dispose(): void {
    this.engine?.dispose();
    this.engine = null;
    this.loading = null;
  }
}
