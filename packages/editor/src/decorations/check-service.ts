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
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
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

const CHECK_PLUGIN_KEY = new PluginKey<DecorationSet>("pubscript-check-decorations");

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
  private lastBlocks: BlockIssues[] = [];
  private issues: CheckedIssue[] = [];
  private ignored = new Set<string>();
  private debounceTimer?: ReturnType<typeof setTimeout>;
  private checkSeq = 0;

  private handleEditorUpdate = (): void => {
    this.scheduleCheck();
  };

  private handleEditorMount = (): void => {
    if (!this.editor) return;
    this.registerDecorationPlugin(this.editor);
    this.syncDecorationsToView();
  };

  constructor(options: CheckServiceOptions) {
    this.spellEngine = options.spellEngine;
    this.grammarEngine = options.grammarEngine ?? null;
    this.language = (options.language ?? "en-US").replace("_", "-");
    this.spellEnabled = options.spellEnabled ?? true;
    this.grammarEnabled = options.grammarEnabled ?? false;
    this.debounceMs = options.debounceMs ?? 400;
    this.onUpdate = options.onUpdate ?? null;
  }

  /** Bind the service to an editor instance and run the first check. */
  attach(editor: TipTapEditor): void {
    this.detach();
    this.editor = editor;
    if (typeof editor.on === "function") {
      editor.on("update", this.handleEditorUpdate);
      editor.on("mount", this.handleEditorMount);
    }
    this.registerDecorationPlugin(editor);
    void this.check();
  }

  private registerDecorationPlugin(editor: TipTapEditor): void {
    try {
      if (editor.isDestroyed || typeof editor.registerPlugin !== "function") return;
      if (typeof editor.unregisterPlugin === "function") {
        editor.unregisterPlugin(CHECK_PLUGIN_KEY);
      }
      const plugin = new Plugin<DecorationSet>({
        key: CHECK_PLUGIN_KEY,
        state: {
          init: () => this.decorations,
          apply: (tr, prevSet) => {
            const meta = tr.getMeta(CHECK_PLUGIN_KEY) as DecorationSet | undefined;
            if (meta !== undefined) return meta;
            return tr.docChanged ? prevSet.map(tr.mapping, tr.doc) : prevSet;
          },
        },
        props: {
          decorations: (state) => CHECK_PLUGIN_KEY.getState(state),
        },
      });
      editor.registerPlugin(plugin);
    } catch {
      /* ignore when mounted headlessly without a live EditorView */
    }
  }

  private syncDecorationsToView(): void {
    const ed = this.editor;
    if (!ed || ed.isDestroyed) return;
    try {
      if (ed.view && typeof ed.view.dispatch === "function") {
        ed.view.dispatch(
          ed.state.tr.setMeta(CHECK_PLUGIN_KEY, this.decorations).setMeta("addToHistory", false),
        );
      }
    } catch {
      /* ignore if view is unmounted */
    }
  }

  private detach(): void {
    const ed = this.editor;
    if (!ed) return;
    if (typeof ed.off === "function") {
      ed.off("update", this.handleEditorUpdate);
      ed.off("mount", this.handleEditorMount);
    }
    try {
      if (!ed.isDestroyed && typeof ed.unregisterPlugin === "function") {
        ed.unregisterPlugin(CHECK_PLUGIN_KEY);
      }
    } catch {
      /* ignore */
    }
    this.editor = null;
  }

  getDecorations(): DecorationSet {
    return this.decorations;
  }

  getIssues(): CheckedIssue[] {
    return this.issues.filter((issue) => !this.ignored.has(issue.id));
  }

  getCounts(): CheckCounts {
    return this.computeCounts(this.getIssues());
  }

  isSpellEnabled(): boolean {
    return this.spellEnabled;
  }

  isGrammarEnabled(): boolean {
    return this.grammarEnabled;
  }

  setSpellEnabled(enabled: boolean): void {
    this.spellEnabled = enabled;
    void this.check();
  }

  setGrammarEnabled(enabled: boolean): void {
    this.grammarEnabled = enabled;
    void this.check();
  }

  /** Clear cached issues & decorations immediately (used on chapter switches). */
  clear(resetIgnored = false): void {
    this.checkSeq += 1;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      delete this.debounceTimer;
    }
    if (resetIgnored) {
      this.ignored.clear();
    }
    this.lastBlocks = [];
    this.issues = [];
    this.decorations = DecorationSet.empty;
    this.syncDecorationsToView();
    this.emit({ issues: [], counts: this.countsSilent(), checking: false });
  }

  /** Clear previous chapter state and immediately re-run checks against current editor doc. */
  async resetAndCheck(resetIgnored = true): Promise<CheckResult> {
    this.clear(resetIgnored);
    return this.check();
  }

  /** Schedule a debounced re-check against the current document state. */
  scheduleCheck(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.check();
    }, this.debounceMs);
  }

  /** Run a full check now (ignores the debounce). */
  async check(): Promise<CheckResult> {
    const seq = ++this.checkSeq;
    if (!this.editor) {
      return { issues: [], counts: this.countsSilent(), checking: false };
    }
    const targetState = this.editor.state;
    const result = await this.runChecks(targetState);
    if (
      seq !== this.checkSeq ||
      !this.editor ||
      this.editor.state.doc !== targetState.doc
    ) {
      const currentVisible = this.getIssues();
      return { issues: currentVisible, counts: this.computeCounts(currentVisible), checking: false };
    }
    this.lastBlocks = result.blocks;
    this.issues = result.issues;
    const visibleIssues = this.getIssues();
    this.decorations = buildCheckDecorations(targetState, result.blocks, this.ignored);
    this.syncDecorationsToView();
    const checkResult: CheckResult = {
      issues: visibleIssues,
      counts: this.computeCounts(visibleIssues),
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
      ? await mapWithConcurrency(blocks, 4, async (block) => {
          try {
            return await this.spellEngine.check(block.text);
          } catch {
            return [] as SpellError[];
          }
        })
      : blocks.map(() => [] as SpellError[]);
    blocks.forEach((block, i) => {
      block.spell = spellErrors[i] ?? [];
    });

    const grammarErrors = this.grammarEnabled && this.grammarEngine
      ? await mapWithConcurrency(blocks, 3, async (block) => {
          if (!block.text.trim()) return [] as GrammarError[];
          try {
            return await this.grammarEngine!.check(block.text, this.language);
          } catch {
            return [] as GrammarError[];
          }
        })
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
    const maxPos = Math.max(1, this.editor.state.doc.content.size);
    const from = Math.max(1, Math.min(issue.from, maxPos));
    const to = Math.max(from, Math.min(issue.to, maxPos));
    const textNode = this.editor.schema.text(replacement);
    const tr = this.editor.state.tr.replaceWith(from, to, textNode);
    this.editor.view.dispatch(tr);
    this.scheduleCheck();
  }

  /** Add a misspelled word to the dictionary so it is no longer flagged. */
  ignoreWord(issue: CheckedIssue): void {
    if (this.spellEngine instanceof HunspellSpellEngine) {
      (this.spellEngine as HunspellSpellEngine).addWord(issue.text);
    }
    this.ignored.add(issue.id);
    const visible = this.getIssues().filter(
      (i) => !(i.kind === "spelling" && i.text === issue.text),
    );
    this.issues = this.issues.filter(
      (i) => !(i.kind === "spelling" && i.text === issue.text),
    );
    this.emit({ issues: visible, counts: this.computeCounts(visible), checking: false });
    void this.check();
  }

  /** Locally suppress an issue without editing the document. */
  ignoreIssue(issue: CheckedIssue): void {
    this.ignored.add(issue.id);
    const visible = this.getIssues();
    if (this.editor && this.lastBlocks.length > 0) {
      this.decorations = buildCheckDecorations(this.editor.state, this.lastBlocks, this.ignored);
      this.syncDecorationsToView();
    }
    this.emit({ issues: visible, counts: this.computeCounts(visible), checking: false });
  }

  dispose(): void {
    this.checkSeq += 1;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      delete this.debounceTimer;
    }
    this.detach();
    if (this.spellEngine instanceof HunspellSpellEngine) {
      this.spellEngine.dispose();
    }
  }
}

