/**
 * CheckService — the glue between spell/grammar engines and the editor.
 *
 * Responsibilities:
 *   - Walk the document block-by-block and run the spell and grammar engines.
 *   - Resolve results to document positions and expose a decoration set for the
 *     editor view plus a flat issue list for the UI.
 *   - Apply suggestions and ignore-lists as document edits.
 *
 * The service is framework-agnostic: it talks to a TipTap editor through the
 * small `TipTapEditor` surface (state, schema, view.dispatch) and reports
 * changes through an `onUpdate` callback so any UI layer can react.
 */
import type { Editor as TipTapEditor } from "@tiptap/core";
import { DecorationSet } from "@tiptap/pm/view";
import type { EditorState } from "@tiptap/pm/state";
import {
  buildCheckDecorations,
  toCheckedIssues,
  collectBlock,
  type BlockIssues,
  type CheckedIssue,
} from "./decorations.js";
import type { SpellEngine, SpellError } from "../spell/spell.js";
import type { GrammarEngine, GrammarError } from "../grammar/grammar.js";
import { HunspellSpellEngine } from "../spell/hunspell-engine.js";

export interface CheckServiceOptions {
  spellEngine: SpellEngine;
  grammarEngine?: GrammarEngine;
  /** Language tag forwarded to the grammar engine (default "en-US"). */
  language?: string;
  spellEnabled?: boolean;
  grammarEnabled?: boolean;
  /** Debounce window for auto-checks triggered by typing (ms). */
  debounceMs?: number;
  /** Fired after every check with the resolved issues and counts. */
  onUpdate?: (result: CheckResult) => void;
}

export interface CheckCounts {
  spelling: number;
  grammar: number;
  total: number;
}

export interface CheckResult {
  issues: CheckedIssue[];
  counts: CheckCounts;
  checking: boolean;
}

/** Run an async mapper over items with a bounded concurrency. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  map: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      results[i] = await map(items[i] as T, i);
    }
  };
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export class CheckService {
  private spellEngine: SpellEngine;
  private grammarEngine: GrammarEngine | null = null;
  private language: string;
  private spellEnabled: boolean;
  private grammarEnabled: boolean;
  private debounceMs: number;
  private onUpdate: ((result: CheckResult) => void) | null = null;

  private editor: TipTapEditor | null = null;
  private decorations: DecorationSet = DecorationSet.empty;
  private issues: CheckedIssue[] = [];
  private ignored = new Set<string>();
  private debounceTimer?: ReturnType<typeof setTimeout>;

  constructor(options: CheckServiceOptions) {
    this.spellEngine = options.spellEngine;
    this.grammarEngine = options.grammarEngine ?? null;
    this.language = options.language ?? "en-US";
    this.spellEnabled = options.spellEnabled ?? true;
    this.grammarEnabled = options.grammarEnabled ?? false;
    this.debounceMs = options.debounceMs ?? 400;
    this.onUpdate = options.onUpdate ?? null;
  }

  /** Bind the service to an editor instance and run the first check. */
  attach(editor: TipTapEditor): void {
    this.editor = editor;
    this.check();
  }

  getDecorations(): DecorationSet {
    return this.decorations;
  }

  getIssues(): CheckedIssue[] {
    return this.issues.filter((issue) => !this.ignored.has(issue.id));
  }

  getCounts(): CheckCounts {
    const spelling = this.issues.filter((i) => i.kind === "spelling").length;
    const grammar = this.issues.filter((i) => i.kind === "grammar").length;
    return { spelling, grammar, total: spelling + grammar };
  }

  isSpellEnabled(): boolean {
    return this.spellEnabled;
  }

  isGrammarEnabled(): boolean {
    return this.grammarEnabled;
  }

  setSpellEnabled(enabled: boolean): void {
    this.spellEnabled = enabled;
    this.check();
  }

  setGrammarEnabled(enabled: boolean): void {
    this.grammarEnabled = enabled;
    this.check();
  }

  /** Schedule a debounced re-check against the current document state. */
  scheduleCheck(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.check(), this.debounceMs);
  }

  /** Run a full check now (ignores the debounce). */
  async check(): Promise<CheckResult> {
    if (!this.editor) return { issues: [], counts: this.countsSilent(), checking: false };
    const result = await this.runChecks(this.editor.state);
    if (!this.editor) return { issues: [], counts: this.countsSilent(), checking: false };
    this.issues = result.issues;
    this.decorations = buildCheckDecorations(this.editor.state, result.blocks);
    const checkResult: CheckResult = {
      issues: result.issues,
      counts: this.computeCounts(result.issues),
      checking: false,
    };
    this.emit(checkResult);
    return checkResult;
  }

  private countsSilent(): CheckCounts {
    return { spelling: 0, grammar: 0, total: 0 };
  }

  private computeCounts(issues: CheckedIssue[]): CheckCounts {
    const spelling = issues.filter((i) => i.kind === "spelling").length;
    const grammar = issues.filter((i) => i.kind === "grammar").length;
    return { spelling, grammar, total: spelling + grammar };
  }

  private emit(result: CheckResult): void {
    this.onUpdate?.(result);
  }

  /** Walk the document, run the engines per block, and resolve positions. */
  private async runChecks(state: EditorState): Promise<{ blocks: BlockIssues[]; issues: CheckedIssue[] }> {
    const blocks: BlockIssues[] = [];
    state.doc.forEach((block, blockStart) => {
      if (!block.childCount) return;
      const { text } = collectBlock(block, blockStart);
      blocks.push({ node: block, blockStart, text, spell: [], grammar: [] });
    });

    const spellErrors = this.spellEnabled
      ? await mapWithConcurrency(blocks, 4, (block) => this.spellEngine.check(block.text))
      : blocks.map(() => [] as SpellError[]);
    blocks.forEach((block, i) => {
      block.spell = spellErrors[i] ?? [];
    });

    const grammarErrors = this.grammarEnabled && this.grammarEngine
      ? await mapWithConcurrency(blocks, 3, (block) =>
          block.text.trim() ? this.grammarEngine!.check(block.text, this.language) : Promise.resolve([]),
        )
      : blocks.map(() => [] as GrammarError[]);
    blocks.forEach((block, i) => {
      block.grammar = grammarErrors[i] ?? [];
    });

    const issues = toCheckedIssues(blocks);
    return { blocks, issues };
  }

  /** Replace a flagged span with a suggestion and re-check. */
  applySuggestion(issue: CheckedIssue, replacement: string): void {
    if (!this.editor || issue.from === issue.to) return;
    const textNode = this.editor.schema.text(replacement);
    const tr = this.editor.state.tr.replaceWith(issue.from, issue.to, textNode);
    this.editor.view.dispatch(tr);
    this.scheduleCheck();
  }

  /** Add a misspelled word to the dictionary so it is no longer flagged. */
  ignoreWord(issue: CheckedIssue): void {
    if (this.spellEngine instanceof HunspellSpellEngine) {
      (this.spellEngine as HunspellSpellEngine).addWord(issue.text);
    }
    this.ignored.add(issue.id);
    this.scheduleCheck();
  }

  /** Locally suppress a grammar issue without editing the document. */
  ignoreIssue(issue: CheckedIssue): void {
    this.ignored.add(issue.id);
    this.onUpdate?.({ issues: this.getIssues(), counts: this.countsSilent(), checking: false });
  }

  dispose(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.spellEngine instanceof HunspellSpellEngine) {
      this.spellEngine.dispose();
    }
    this.editor = null;
  }
}

