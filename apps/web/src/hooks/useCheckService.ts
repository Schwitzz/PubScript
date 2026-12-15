/**
 * useCheckService — wires the editor's CheckService into the WritingView.
 *
 * Creates the spell/grammar engines from the user's settings, attaches the
 * service to the editor, and exposes the resolved issues, counts, and action
 * handlers to the CheckPanel.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@pubscript/editor";
import type { CheckedIssue } from "@pubscript/editor";
import { CheckService } from "@pubscript/editor";
import { HunspellSpellEngine } from "@pubscript/editor";
import { LanguageToolEngine, LocalGrammarEngine } from "@pubscript/editor";
import { useSettings } from "../store/settings.js";
import { useProjectStore } from "../store/project-store.js";

interface UseCheckServiceOptions {
  editor: Editor | null;
}

interface UseCheckServiceResult {
  service: CheckService | null;
  issues: CheckedIssue[];
  counts: { all: number; spelling: number; grammar: number } | null;
  activeIndex: number | null;
  open: boolean;
  setOpen: (open: boolean) => void;
  refresh: (opts?: { resetIgnored?: boolean }) => void;
  onNavigate: (issue: CheckedIssue) => void;
  onApply: (issue: CheckedIssue, replacement: string) => void;
  onDismiss: (issue: CheckedIssue) => void;
  onAddToDictionary: (word: string) => void;
  onToggleSpell: () => void;
  onToggleGrammar: () => void;
}

/** Load the user's personal dictionary from localStorage. */
function loadDictionary(): string[] {
  try {
    const raw = localStorage.getItem("ps:dictionary");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((w) => typeof w === "string") : [];
  } catch {
    return [];
  }
}

/** Persist the user's personal dictionary to localStorage. */
function saveDictionary(words: string[]): void {
  try {
    localStorage.setItem("ps:dictionary", JSON.stringify(words));
  } catch {
    // Ignore write failures (private mode, quota, etc.).
  }
}

export function useCheckService({ editor }: UseCheckServiceOptions): UseCheckServiceResult {
  const {
    enableSpellcheck,
    enableGrammarCheck,
    spellcheckLanguage,
    grammarProvider,
    grammarServerUrl,
    grammarApiKey,
  } = useSettings();

  const entities = useProjectStore((s) => s.entities);
  const entityWordsKey = useMemo(() => {
    const words = new Set<string>();
    for (const ent of entities) {
      if ("name" in ent && typeof ent.name === "string") {
        for (const token of ent.name.match(/\p{L}+(?:['’-]\p{L}+)*/gu) ?? []) {
          if (token.length >= 2) words.add(token);
        }
      }
      if ("aliases" in ent && Array.isArray(ent.aliases)) {
        for (const alias of ent.aliases) {
          if (typeof alias === "string") {
            for (const token of alias.match(/\p{L}+(?:['’-]\p{L}+)*/gu) ?? []) {
              if (token.length >= 2) words.add(token);
            }
          }
        }
      }
    }
    return Array.from(words).sort().join("|");
  }, [entities]);

  const serviceRef = useRef<CheckService | null>(null);
  const [issues, setIssues] = useState<CheckedIssue[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [counts, setCounts] = useState<UseCheckServiceResult["counts"]>(null);
  const [open, setOpen] = useState(false);
  const [dictionary, setDictionary] = useState<string[]>(loadDictionary);
  const dictionaryRef = useRef<string[]>(dictionary);
  dictionaryRef.current = dictionary;

  // (Re)create the engines whenever settings or editor instance change.
  useEffect(() => {
    serviceRef.current?.dispose();
    serviceRef.current = null;
    if (!editor) return undefined;

    // Build the spell engine from the bundled English dictionary + saved user words
    // + project Entity names (Characters, Locations, Factions, Items, Glossary).
    const spellEngine = new HunspellSpellEngine();
    for (const word of dictionaryRef.current) {
      spellEngine.addWord(word);
    }
    if (entityWordsKey) {
      for (const word of entityWordsKey.split("|")) {
        if (word) spellEngine.addWord(word);
      }
    }

    // Build the grammar engine based on the provider.
    let grammarEngine;
    if (enableGrammarCheck) {
      if (grammarProvider === "languagetool") {
        grammarEngine = new LanguageToolEngine({
          baseUrl: grammarServerUrl.trim() || "https://api.languagetool.org",
          ...(grammarApiKey ? { apiKey: grammarApiKey } : {}),
          timeout: 10000,
        });
      } else {
        grammarEngine = new LocalGrammarEngine();
      }
    }

    // Create the service.
    const options = {
      spellEngine,
      ...(grammarEngine ? { grammarEngine } : {}),
      language: spellcheckLanguage,
      spellEnabled: enableSpellcheck,
      grammarEnabled: enableGrammarCheck,
      debounceMs: 400,
      onUpdate: (result: { issues: CheckedIssue[]; counts: { spelling: number; grammar: number; total: number } }) => {
        setIssues(result.issues);
        setActiveIndex((prev) =>
          prev !== null && prev < result.issues.length ? prev : null,
        );
        setCounts({
          all: result.counts.total,
          spelling: result.counts.spelling,
          grammar: result.counts.grammar,
        });
      },
    };

    const service = new CheckService(options);
    service.attach(editor);
    serviceRef.current = service;

    return () => {
      service.dispose();
      serviceRef.current = null;
    };
  }, [
    editor,
    enableSpellcheck,
    enableGrammarCheck,
    spellcheckLanguage,
    grammarProvider,
    grammarServerUrl,
    grammarApiKey,
    entityWordsKey,
  ]);

  // Persist the personal dictionary.
  useEffect(() => {
    saveDictionary(dictionary);
  }, [dictionary]);

  const refresh = useCallback((opts?: { resetIgnored?: boolean }) => {
    if (opts?.resetIgnored) {
      setActiveIndex(null);
    }
    if (serviceRef.current) {
      void serviceRef.current.resetAndCheck(opts?.resetIgnored ?? false);
    } else {
      setIssues([]);
      setCounts({ all: 0, spelling: 0, grammar: 0 });
    }
  }, []);

  const onApply = useCallback(
    (issue: CheckedIssue, replacement: string) => {
      serviceRef.current?.applySuggestion(issue, replacement);
    },
    [],
  );

  const onDismiss = useCallback(
    (issue: CheckedIssue) => {
      serviceRef.current?.ignoreIssue(issue);
    },
    [],
  );

  const onAddToDictionary = useCallback((word: string) => {
    serviceRef.current?.ignoreWord({ id: `ignore:${word}`, text: word } as CheckedIssue);
    setDictionary((prev) => (prev.includes(word) ? prev : [...prev, word]));
  }, []);

  const onToggleSpell = useCallback(() => {
    serviceRef.current?.setSpellEnabled(!serviceRef.current.isSpellEnabled());
  }, []);

  const onToggleGrammar = useCallback(() => {
    serviceRef.current?.setGrammarEnabled(!serviceRef.current.isGrammarEnabled());
  }, []);

  const onNavigate = useCallback(
    (issue: CheckedIssue) => {
      if (!serviceRef.current || !editor) return;
      const idx = issues.indexOf(issue);
      setActiveIndex(idx >= 0 ? idx : null);
      const maxPos = Math.max(1, editor.state.doc.content.size);
      const from = Math.max(1, Math.min(issue.from, maxPos));
      const to = Math.max(from, Math.min(issue.to, maxPos));
      try {
        editor.commands.setTextSelection({ from, to });
        const view = editor.view;
        view.focus();
        const domAt = view.domAtPos(from);
        const targetNode = domAt.node;
        const el =
          targetNode.nodeType === 3
            ? targetNode.parentElement
            : (targetNode as HTMLElement | null);
        if (el && typeof el.scrollIntoView === "function") {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          editor.commands.scrollIntoView();
        }
      } catch {
        /* ignore if editor view is detached */
      }
    },
    [editor, issues],
  );

  return {
    service: serviceRef.current,
    issues,
    counts,
    activeIndex,
    open,
    setOpen,
    refresh,
    onNavigate,
    onApply,
    onDismiss,
    onAddToDictionary,
    onToggleSpell,
    onToggleGrammar,
  };
}
