/**
 * WritingView — the manuscript editor surface with an OnlyOffice / Word-style
 * formatting toolbar, typography suite, line numbers, and focus mode.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  EditorContent,
  usePubScriptEditor,
  type Editor,
  SCENE_BREAK,
  FOOTNOTE,
  setSuggestionPins,
  setActiveSuggestionPin,
  clearSuggestionPins,
  getSuggestionPin,
  getAllSuggestionPins,
  extractBlockTextWithPositions,
  matchSpanToDocRange,
  type PinnedSuggestionRange,
} from "@pubscript/editor";
import type { DocumentRef, AutosaveState } from "@pubscript/core";
import { Modal, Input, Button, toast } from "@pubscript/ui";
import { useProjectStore } from "../store/project-store.js";
import {
  useSettings,
  FONT_FAMILIES,
  type FontFamily,
  type IndentStyle,
  type ToolbarItemId,
} from "../store/settings.js";
import { ContextRail } from "../features/entities/ContextRail.js";
import { MentionPopover } from "../features/entities/MentionPopover.js";
import { cleanSuggestionNeedle, findAnchoredSpan } from "../features/ai/text-match.js";
import { CheckPanel } from "./CheckPanel.js";
import { useCheckService } from "../hooks/useCheckService.js";

/** Count words in the editor document. */
function countWords(editor: Editor | null): number {
  if (!editor) return 0;
  const text = editor.state.doc.textContent;
  if (!text.trim()) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Count occurrences of a node type in the editor document. */
function countNode(editor: Editor | null, nodeType: string): number {
  if (!editor) return 0;
  let count = 0;
  editor.state.doc.forEach((node) => {
    if (node.type.name === nodeType) count += 1;
  });
  return count;
}

/** Format the autosave status for the indicator. */
function autosaveLabel(status: AutosaveState): string {
  if (status.saving) return "Saving…";
  if (status.dirty) return "Unsaved";
  if (!status.lastSavedAt) return "Saved";
  const seconds = Math.max(
    0,
    Math.round((Date.now() - new Date(status.lastSavedAt).getTime()) / 1000),
  );
  return seconds < 5 ? "Saved just now" : `Saved ${seconds}s ago`;
}

interface WritingViewProps {
  /** Fired when the user picks a different chapter from the nav. */
  onChapterChange?: (id: string) => void;
}

const FONT_SIZES = [11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28, 32, 36];
const LINE_SPACINGS = [1.0, 1.15, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.0, 2.2, 2.5];
const COLUMN_WIDTHS = [
  { value: 600, label: "Narrow (600px)" },
  { value: 660, label: "Book (660px)" },
  { value: 720, label: "Standard (720px)" },
  { value: 780, label: "Wide (780px)" },
  { value: 860, label: "Manuscript (860px)" },
  { value: 980, label: "Full Page (980px)" },
];

const INDENT_OPTIONS: Array<{ value: IndentStyle; label: string; desc: string }> = [
  { value: "none", label: "None (Manual Tab)", desc: "0 em · Use Tab manually" },
  { value: "minimal", label: "Minimal Indent", desc: "1.25 em · Compact first-line" },
  { value: "standard", label: "Standard Indent", desc: "2.25 em · Book manuscript" },
  { value: "deep", label: "Deep Indent", desc: "3.50 em · Deep literary indent" },
];

interface DropdownOption {
  value: string;
  label: string;
  sublabel?: string;
  group?: string;
  style?: React.CSSProperties;
}

function ToolbarIconDropdown({
  title,
  icon,
  value,
  options,
  onSelect,
}: {
  title: string;
  icon: ReactNode;
  value: string;
  options: DropdownOption[];
  onSelect: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [open]);

  const activeOpt = options.find((o) => o.value === value);

  return (
    <div ref={wrapRef} className="ps-tool-dropdown-wrap">
      <button
        type="button"
        className={`ps-tool-icon ps-tool-dropdown-btn${open ? " is-active" : ""}`}
        title={activeOpt ? `${title}: ${activeOpt.label}` : title}
        aria-label={title}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <svg
          viewBox="0 0 8 8"
          width="7"
          height="7"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          className="ps-tool-dropdown-caret"
        >
          <path d="M1.5 2.8L4 5.3l2.5-2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="ps-toolbar-dropdown-menu" role="listbox" aria-label={title}>
          {options.map((opt, idx) => {
            const prevGroup = idx > 0 ? options[idx - 1]?.group : undefined;
            const showGroupHeader = opt.group && opt.group !== prevGroup;
            const isActive = opt.value === value;
            return (
              <div key={opt.value}>
                {showGroupHeader && (
                  <div className="ps-toolbar-dropdown-group">{opt.group}</div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  className={`ps-toolbar-dropdown-item${isActive ? " is-active" : ""}`}
                  style={opt.style}
                  onClick={() => {
                    onSelect(opt.value);
                    setOpen(false);
                  }}
                >
                  <span className="ps-toolbar-dropdown-check">{isActive ? "✓" : ""}</span>
                  <span className="ps-toolbar-dropdown-label">{opt.label}</span>
                  {opt.sublabel && (
                    <span className="ps-toolbar-dropdown-sub">{opt.sublabel}</span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function WritingView({ onChapterChange }: WritingViewProps) {
  const navigate = useNavigate();
  const project = useProjectStore((s) => s.project);
  const chapters = useProjectStore((s) => s.chapters);
  const activeChapterId = useProjectStore((s) => s.activeChapterId);
  const selectChapter = useProjectStore((s) => s.selectChapter);
  const createChapter = useProjectStore((s) => s.createChapter);
  const renameChapter = useProjectStore((s) => s.renameChapter);
  const deleteChapter = useProjectStore((s) => s.deleteChapter);
  const scheduleSave = useProjectStore((s) => s.scheduleSave);
  const saveChapterNow = useProjectStore((s) => s.saveChapterNow);
  const flushAutosave = useProjectStore((s) => s.flushAutosave);
  const autosave = useProjectStore((s) => s.autosave);
  const entities = useProjectStore((s) => s.entities);
  const highlightedLine = useProjectStore((s) => s.highlightedLine);
  const highlightedText = useProjectStore((s) => s.highlightedText);
  const highlightedChapterId = useProjectStore((s) => s.highlightedChapterId);
  const highlightedSuggestionId = useProjectStore((s) => s.highlightedSuggestionId);
  const pendingSuggestionPins = useProjectStore((s) => s.pendingSuggestionPins);
  const registerLivePinApplier = useProjectStore((s) => s.registerLivePinApplier);
  const highlightSeq = useProjectStore((s) => s.highlightSeq);
  const docExternalRev = useProjectStore((s) => s.docExternalRev);

  const autoSave = useSettings((st) => st.autoSave);
  const fontFamily = useSettings((st) => st.fontFamily);
  const fontSize = useSettings((st) => st.fontSize);
  const leading = useSettings((st) => st.leading);
  const measure = useSettings((st) => st.measure);
  const indentStyle = useSettings((st) => st.indentStyle);
  const toolbarItems = useSettings((st) => st.toolbarItems);
  const showLineNumbers = useSettings((st) => st.showLineNumbers);
  const focusMode = useSettings((st) => st.focusMode);
  const setSettings = useSettings((st) => st.set);

  const [showContextRail, setShowContextRail] = useState(false);
  const [formattingOpen, setFormattingOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : true,
  );
  const hasTool = (id: ToolbarItemId) => toolbarItems.includes(id);
  const [renamingChapter, setRenamingChapter] = useState(false);
  const [chapterTitleDraft, setChapterTitleDraft] = useState("");
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false);
  const chapterMenuRef = useRef<HTMLDivElement | null>(null);
  const [resolvedDomChildIdx, setResolvedDomChildIdx] = useState<number | null>(null);
  const [, setToolbarTick] = useState(0);

  useEffect(() => {
    if (!chapterMenuOpen) return undefined;
    const onDocDown = (e: MouseEvent) => {
      if (chapterMenuRef.current && !chapterMenuRef.current.contains(e.target as Node)) {
        setChapterMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [chapterMenuOpen]);

  const editorDomRef = useRef<HTMLDivElement | null>(null);

  const chapter = chapters.find((c) => c.id === activeChapterId) ?? null;
  const projectId = project?.id ?? null;

  const { editor } = usePubScriptEditor({
    ...(chapter ? { content: chapter.doc } : {}),
    onUpdate: (ed) => {
      setToolbarTick((t) => t + 1);
      if (!chapter || !projectId) return;
      const json = ed.getJSON().content;
      const ref: DocumentRef = {
        id: chapter.id,
        projectId,
        bookId: chapter.bookId,
        title: chapter.title,
        doc: { type: "doc", content: json ?? [] },
        rev: chapter.rev,
      };
      scheduleSave(ref);
    },
  });

  // Re-render toolbar active states on cursor selection change.
  useEffect(() => {
    if (!editor) return;
    const onSel = () => setToolbarTick((t) => t + 1);
    editor.on("selectionUpdate", onSel);
    return () => {
      editor.off("selectionUpdate", onSel);
    };
  }, [editor]);

  const check = useCheckService({ editor });
  const prevSyncedChapterRef = useRef<{ chapterId: string | null; docExternalRev: number }>({
    chapterId: chapter?.id ?? null,
    docExternalRev,
  });

  // Sync content when the active chapter changes or when an AI suggestion edit is applied,
  // and immediately refresh spell/grammar checks against the newly active chapter.
  useEffect(() => {
    if (!editor || !chapter) return;
    const prev = prevSyncedChapterRef.current;
    const chapterChanged = prev.chapterId !== chapter.id;
    const revChanged = prev.docExternalRev !== docExternalRev;
    if (!chapterChanged && !revChanged) return;
    prevSyncedChapterRef.current = { chapterId: chapter.id, docExternalRev };
    try {
      editor.commands.setContent(chapter.doc, { emitUpdate: false });
    } catch {
      /* ignore invalid intermediate content */
    }
    check.refresh({ resetIgnored: chapterChanged });
  }, [editor, chapter?.id, docExternalRev, check.refresh]);

  // Register live ProseMirror pin applier so clicking Accept on a suggestion in
  // the active chapter replaces the exact live-mapped (from, to) span even if
  // the author manually typed or edited words inside/around the phrase.
  useEffect(() => {
    if (!editor || !chapter) {
      registerLivePinApplier(null);
      return undefined;
    }
    const activeChId = chapter.id;
    registerLivePinApplier((suggestionId, targetChapterId, newText) => {
      if (targetChapterId && targetChapterId !== activeChId) return false;
      const pin = getSuggestionPin(editor, suggestionId);
      if (!pin || pin.to <= pin.from) return false;
      const maxPos = editor.state.doc.content.size;
      const from = Math.max(0, Math.min(maxPos, pin.from));
      const to = Math.max(from, Math.min(maxPos, pin.to));
      if (to <= from) return false;
      editor.chain().insertContentAt({ from, to }, newText).run();
      return true;
    });
    return () => registerLivePinApplier(null);
  }, [editor, chapter?.id, registerLivePinApplier]);

  // Track which chapter/external-rev our live ProseMirror pins belong to so we
  // preserve live-mapped positions during manual typing and only re-resolve when
  // new suggestions arrive, chapter changes, or external revisions apply.
  const pinnedDocRef = useRef<{ chapterId: string | null; docExternalRev: number }>({
    chapterId: null,
    docExternalRev: -1,
  });

  useEffect(() => {
    if (!editor || !chapter) return;
    const docChangedExternally =
      pinnedDocRef.current.chapterId !== chapter.id ||
      pinnedDocRef.current.docExternalRev !== docExternalRev;
    pinnedDocRef.current = { chapterId: chapter.id, docExternalRev };

    const chapterPins = pendingSuggestionPins.filter(
      (p) => !p.chapterId || p.chapterId === chapter.id,
    );
    if (chapterPins.length === 0) {
      clearSuggestionPins(editor);
      return;
    }

    const existingLive = docChangedExternally ? new Map() : getAllSuggestionPins(editor);
    const doc = editor.state.doc;

    // Collect top-level blocks once for fast span resolution
    const blocks: Array<{
      domIdx: number;
      nonEmptyIdx: number;
      text: string;
      positions: number[];
    }> = [];
    let nonEmptyCounter = 0;
    doc.forEach((blockNode, blockOffset, domIdx) => {
      const { text, positions } = extractBlockTextWithPositions(blockNode, blockOffset);
      if (text.trim().length > 0) {
        nonEmptyCounter += 1;
        blocks.push({ domIdx, nonEmptyIdx: nonEmptyCounter, text, positions });
      }
    });

    const resolved: PinnedSuggestionRange[] = [];
    for (const item of chapterPins) {
      const live = existingLive.get(item.id);
      if (live && live.to > live.from && live.to <= doc.content.size) {
        resolved.push({ id: item.id, from: live.from, to: live.to });
        continue;
      }

      const needle = cleanSuggestionNeedle(item.originalText ?? "");
      if (!needle && !item.prefixContext && !item.suffixContext) continue;

      const ordered = [...blocks];
      if (item.lineNumber != null && item.lineNumber >= 1) {
        ordered.sort(
          (a, b) =>
            Math.abs(a.nonEmptyIdx - item.lineNumber!) -
            Math.abs(b.nonEmptyIdx - item.lineNumber!),
        );
      }

      for (const blk of ordered) {
        const span = findAnchoredSpan(blk.text, needle, {
          prefixContext: item.prefixContext,
          suffixContext: item.suffixContext,
        });
        if (span) {
          const range = matchSpanToDocRange(blk.positions, span.index, span.length);
          if (range) {
            resolved.push({ id: item.id, from: range.from, to: range.to });
            break;
          }
        }
      }
    }

    const activeId =
      highlightedChapterId && highlightedChapterId !== chapter.id
        ? null
        : highlightedSuggestionId;
    setSuggestionPins(editor, resolved, activeId);
  }, [
    editor,
    chapter?.id,
    docExternalRev,
    pendingSuggestionPins,
    highlightedChapterId,
    highlightedSuggestionId,
  ]);

  // Highlight the target text span (via live ProseMirror pin decoration or CSS
  // Custom Highlight API) strictly scoped to the reviewed chapter.
  useEffect(() => {
    const clearCustomHighlight = () => {
      try {
        const cssAny = globalThis.CSS as unknown as {
          highlights?: { delete: (name: string) => void };
        };
        cssAny?.highlights?.delete("ps-ai-target");
      } catch {
        /* ignore */
      }
    };

    clearCustomHighlight();
    const editorDom = editorDomRef.current;
    if (!editorDom) {
      setResolvedDomChildIdx(null);
      return undefined;
    }
    const pmRoot = editorDom.querySelector(".ProseMirror");
    if (!pmRoot) {
      setResolvedDomChildIdx(null);
      return undefined;
    }

    // Chapter guard: never highlight a suggestion belonging to a different chapter!
    if (highlightedChapterId && chapter && highlightedChapterId !== chapter.id) {
      setActiveSuggestionPin(editor, null);
      setResolvedDomChildIdx(null);
      return clearCustomHighlight;
    }

    const children = Array.from(pmRoot.children) as HTMLElement[];

    // 1. Prefer the live ProseMirror-mapped suggestion pin (immune to manual typing!)
    if (editor && highlightedSuggestionId) {
      const pin = getSuggestionPin(editor, highlightedSuggestionId);
      if (pin && pin.to > pin.from && pin.to <= editor.state.doc.content.size) {
        setActiveSuggestionPin(editor, highlightedSuggestionId);
        try {
          const blockIdx = editor.state.doc.resolve(pin.from).index(0) + 1;
          setResolvedDomChildIdx(blockIdx);
          const targetEl = children[blockIdx - 1];
          if (targetEl && typeof targetEl.scrollIntoView === "function") {
            targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        } catch {
          setResolvedDomChildIdx(null);
        }
        return clearCustomHighlight;
      }
    }

    if (editor) {
      setActiveSuggestionPin(editor, null);
    }

    const needle = cleanSuggestionNeedle(highlightedText ?? "");
    const activePinMeta = highlightedSuggestionId
      ? pendingSuggestionPins.find((p) => p.id === highlightedSuggestionId)
      : undefined;

    if (needle) {
      // Search blocks starting near highlightedLine if provided so repeated
      // phrases highlight the intended occurrence first.
      const order = children.map((_, idx) => idx);
      if (highlightedLine != null && highlightedLine >= 1) {
        const nonEmptyDomIdx: number[] = [];
        children.forEach((el, idx) => {
          if ((el.textContent ?? "").trim().length > 0) nonEmptyDomIdx.push(idx);
        });
        const preferred =
          nonEmptyDomIdx[highlightedLine - 1] ??
          Math.min(highlightedLine - 1, Math.max(0, children.length - 1));
        order.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
      }

      for (const i of order) {
        const childEl = children[i]!;
        const textNodes: { node: Text; start: number; end: number }[] = [];
        let full = "";
        const walker = document.createTreeWalker(
          childEl,
          NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
        );
        let cur = walker.nextNode();
        while (cur) {
          if (cur.nodeType === Node.TEXT_NODE) {
            const t = cur as Text;
            const len = t.nodeValue?.length ?? 0;
            if (len > 0) {
              textNodes.push({ node: t, start: full.length, end: full.length + len });
              full += t.nodeValue;
            }
          } else if (cur.nodeType === Node.ELEMENT_NODE) {
            const tag = (cur as Element).tagName;
            if (tag === "BR") {
              full += " ";
            } else if (
              (tag === "P" || tag === "LI" || tag === "DIV") &&
              full.length > 0 &&
              !/\s$/.test(full)
            ) {
              full += " ";
            }
          }
          cur = walker.nextNode();
        }
        if (!full.trim()) continue;

        const span = findAnchoredSpan(full, needle, {
          prefixContext: activePinMeta?.prefixContext,
          suffixContext: activePinMeta?.suffixContext,
        });
        if (span) {
          const matchIdx = span.index;
          const matchEnd = span.index + span.length;
          setResolvedDomChildIdx(i + 1);
          if (typeof childEl.scrollIntoView === "function") {
            childEl.scrollIntoView({ behavior: "smooth", block: "center" });
          }

          // Highlight the exact inline phrase/clause/sentence via CSS.highlights
          try {
            const startEntry =
              textNodes.find((n) => matchIdx >= n.start && matchIdx < n.end) ??
              textNodes.find((n) => n.end > matchIdx);
            const endEntry =
              textNodes.find((n) => matchEnd > n.start && matchEnd <= n.end) ??
              [...textNodes].reverse().find((n) => n.start < matchEnd);
            if (startEntry && endEntry && typeof Range !== "undefined") {
              const startOffset = Math.max(
                0,
                Math.min(startEntry.node.length, matchIdx - startEntry.start),
              );
              const endOffset = Math.max(
                0,
                Math.min(endEntry.node.length, matchEnd - endEntry.start),
              );
              const range = document.createRange();
              range.setStart(startEntry.node, startOffset);
              range.setEnd(endEntry.node, endOffset);
              const HighlightCtor = (globalThis as unknown as {
                Highlight?: new (...ranges: Range[]) => unknown;
              }).Highlight;
              const cssAny = globalThis.CSS as unknown as {
                highlights?: { set: (name: string, h: unknown) => void };
              };
              if (HighlightCtor && cssAny?.highlights) {
                cssAny.highlights.set("ps-ai-target", new HighlightCtor(range));
              }
            }
          } catch {
            /* ignore if CSS Custom Highlight API is unavailable */
          }
          return clearCustomHighlight;
        }
      }
    }

    if (highlightedLine != null && highlightedLine >= 1) {
      // Map highlightedLine to the Nth non-empty block so blank lines are skipped
      const nonEmptyDomIndices: number[] = [];
      children.forEach((el, idx) => {
        if ((el.textContent ?? "").trim().length > 0) {
          nonEmptyDomIndices.push(idx + 1);
        }
      });
      const domIdx =
        nonEmptyDomIndices[highlightedLine - 1] ??
        (highlightedLine <= children.length ? highlightedLine : null);
      setResolvedDomChildIdx(domIdx);
      const targetEl = domIdx ? children[domIdx - 1] : null;
      if (targetEl && typeof targetEl.scrollIntoView === "function") {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return clearCustomHighlight;
    }

    setResolvedDomChildIdx(null);
    return clearCustomHighlight;
  }, [
    editor,
    highlightedText,
    highlightedLine,
    highlightedChapterId,
    highlightedSuggestionId,
    pendingSuggestionPins,
    highlightSeq,
    docExternalRev,
    chapter?.id,
  ]);

  // Keyboard shortcuts: F2 toggles focus mode; Ctrl+S / Cmd+S saves chapter immediately.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        setSettings({ focusMode: !focusMode });
      } else if ((e.metaKey || e.ctrlKey) && typeof e.key === "string" && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveChapterNow().then(() => {
          toast.success("Chapter saved");
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusMode, setSettings, saveChapterNow]);

  // Flush pending edits when the user closes or navigates away.
  useEffect(() => {
    const onBeforeUnload = () => flushAutosave();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [flushAutosave]);

  if (!project) {
    return <div className="ps-emptystate">No project yet.</div>;
  }
  if (!chapter) {
    return <div className="ps-emptystate">This project has no chapters.</div>;
  }

  const wordCount = countWords(editor);
  const sceneCount = countNode(editor, SCENE_BREAK);
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 250));

  // Helpers for block style & alignment
  const currentBlockStyle = (): string => {
    if (!editor) return "paragraph";
    if (editor.isActive("heading", { level: 1 })) return "h1";
    if (editor.isActive("heading", { level: 2 })) return "h2";
    if (editor.isActive("heading", { level: 3 })) return "h3";
    if (editor.isActive("blockquote")) return "blockquote";
    if (editor.isActive("codeBlock")) return "codeBlock";
    return "paragraph";
  };

  const applyBlockStyle = (val: string) => {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (val === "paragraph") chain.setParagraph().run();
    else if (val === "h1") chain.toggleHeading({ level: 1 }).run();
    else if (val === "h2") chain.toggleHeading({ level: 2 }).run();
    else if (val === "h3") chain.toggleHeading({ level: 3 }).run();
    else if (val === "blockquote") chain.toggleBlockquote().run();
    else if (val === "codeBlock") chain.toggleCodeBlock().run();
  };

  const currentTextAlign = (): string => {
    if (!editor) return "left";
    const attrs =
      editor.getAttributes("paragraph").textAlign ||
      editor.getAttributes("heading").textAlign ||
      "left";
    return String(attrs);
  };

  const setTextAlign = (align: "left" | "center" | "right" | "justify") => {
    if (!editor) return;
    const indentPatch =
      align === "center" || align === "right" ? { textIndent: "0em" } : {};
    editor
      .chain()
      .focus()
      .updateAttributes("paragraph", { textAlign: align, ...indentPatch })
      .updateAttributes("heading", { textAlign: align, ...indentPatch })
      .updateAttributes("blockquote", { textAlign: align, ...indentPatch })
      .run();
    setToolbarTick((t) => t + 1);
  };

  const insertSceneBreak = () => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent({ type: SCENE_BREAK })
      .run();
  };

  const insertFootnote = () => {
    if (!editor) return;
    const num = countNode(editor, FOOTNOTE) + 1;
    editor
      .chain()
      .focus()
      .insertContent({
        type: FOOTNOTE,
        attrs: { id: `fn-${num}`, number: String(num) },
      })
      .run();
  };

  return (
    <div className="ps-writing">
      {/* OnlyOffice / Word-style Formatting Toolbar */}
      <div className="ps-writing-toolbar" role="toolbar" aria-label="Formatting Toolbar">
        {/* Chapter Selector & Actions */}
        <div className="ps-toolbar-group ps-toolbar-chapter-group">
          <select
            className="ps-toolbar-select ps-toolbar-chapter-select"
            aria-label="Active Chapter"
            value={activeChapterId ?? ""}
            onChange={(e) => {
              const id = e.target.value;
              void selectChapter(id);
              onChapterChange?.(id);
            }}
          >
            {chapters.map((c, i) => (
              <option key={c.id} value={c.id}>
                {c.title || `Chapter ${i + 1}`}
              </option>
            ))}
          </select>
          <div ref={chapterMenuRef} className="ps-tool-dropdown-wrap">
            <button
              type="button"
              className={`ps-tool-icon${chapterMenuOpen ? " is-active" : ""}`}
              title="Chapter Actions (New, Rename, Delete, Save)"
              aria-label="Chapter Actions"
              aria-expanded={chapterMenuOpen}
              aria-haspopup="menu"
              onClick={() => setChapterMenuOpen((o) => !o)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
                <circle cx="3.5" cy="8" r="1.3" />
                <circle cx="8" cy="8" r="1.3" />
                <circle cx="12.5" cy="8" r="1.3" />
              </svg>
            </button>
            {chapterMenuOpen && (
              <div className="ps-toolbar-dropdown-menu" role="menu" aria-label="Chapter Actions">
                <button
                  type="button"
                  role="menuitem"
                  className="ps-toolbar-dropdown-item"
                  onClick={async () => {
                    setChapterMenuOpen(false);
                    const ch = await createChapter();
                    if (ch) toast.success(`Created ${ch.title}`);
                  }}
                >
                  <span className="ps-toolbar-dropdown-check">+</span>
                  <span className="ps-toolbar-dropdown-label">New Chapter</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ps-toolbar-dropdown-item"
                  onClick={() => {
                    setChapterMenuOpen(false);
                    setChapterTitleDraft(chapter.title);
                    setRenamingChapter(true);
                  }}
                >
                  <span className="ps-toolbar-dropdown-check">✎</span>
                  <span className="ps-toolbar-dropdown-label">Rename Chapter…</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ps-toolbar-dropdown-item"
                  onClick={() => {
                    setChapterMenuOpen(false);
                    void saveChapterNow().then(() => {
                      toast.success("Chapter saved");
                    });
                  }}
                >
                  <span className="ps-toolbar-dropdown-check">💾</span>
                  <span className="ps-toolbar-dropdown-label">Save Now (Ctrl+S)</span>
                </button>
                {chapters.length > 1 && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-toolbar-dropdown-item"
                    style={{ color: "var(--ps-danger)" }}
                    onClick={() => {
                      setChapterMenuOpen(false);
                      void deleteChapter(chapter.id);
                      toast.info(`Deleted ${chapter.title}`);
                    }}
                  >
                    <span className="ps-toolbar-dropdown-check">✕</span>
                    <span className="ps-toolbar-dropdown-label">Delete Chapter</span>
                  </button>
                )}
              </div>
            )}
          </div>
          {!autoSave && autosave.dirty && (
            <button
              type="button"
              className="ps-tool-icon is-active"
              title="Save Chapter Now (Ctrl+S)"
              aria-label="Save Chapter Now"
              onClick={() => {
                void saveChapterNow().then(() => {
                  toast.success("Chapter saved");
                });
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M3 2.5h8.2L13.5 4.8v8.2a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z" strokeLinejoin="round" />
                <path d="M5 2.5v3.5h5V2.5M4.5 13.5V9h7v4.5" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className={`ps-tool-icon ps-formatting-toggle-btn${formattingOpen ? " is-active" : ""}`}
            title={formattingOpen ? "Minimize Formatting Tools" : "Show Formatting Tools"}
            aria-label="Toggle Formatting Tools"
            aria-expanded={formattingOpen}
            onClick={() => setFormattingOpen((o) => !o)}
          >
            <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "-0.02em" }}>
              Aa {formattingOpen ? "▴" : "▾"}
            </span>
          </button>
        </div>

        <div className={`ps-toolbar-collapsible${formattingOpen ? " is-open" : " is-minimized"}`}>
          {(hasTool("undo") || hasTool("redo")) && (
            <>
              <span className="ps-toolbar-sep" />
              <div className="ps-toolbar-group">
                {hasTool("undo") && (
                  <button
                    type="button"
                    className="ps-tool-icon"
                    title="Undo (Ctrl+Z)"
                    aria-label="Undo"
                    onClick={() => editor?.chain().focus().undo().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M6 4L2.5 7.5 6 11" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M3 7.5h6.5a3.5 3.5 0 0 1 0 7H8" strokeLinecap="round" />
                    </svg>
                  </button>
                )}
                {hasTool("redo") && (
                  <button
                    type="button"
                    className="ps-tool-icon"
                    title="Redo (Ctrl+Y)"
                    aria-label="Redo"
                    onClick={() => editor?.chain().focus().redo().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M10 4l3.5 3.5L10 11" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M13 7.5H6.5a3.5 3.5 0 0 0 0 7H8" strokeLinecap="round" />
                    </svg>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Typography Icon Dropdowns: Paragraph Style, Font Family, Font Size (Issue #9.2, #9.3, #9.4) */}
          {(hasTool("paragraph") || hasTool("fontFamily") || hasTool("fontSize")) && (
            <>
              <span className="ps-toolbar-sep" />
              <div className="ps-toolbar-group">
                {hasTool("paragraph") && (
                  <ToolbarIconDropdown
                    title="Paragraph / Heading Style"
                    value={currentBlockStyle()}
                    onSelect={(val) => applyBlockStyle(val)}
                    icon={
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6">
                        <path d="M7.5 3v10M10.5 3v10M12 3H6a2.5 2.5 0 0 0 0 5h1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                    options={[
                      { value: "paragraph", label: "Normal Text" },
                      { value: "h1", label: "Heading 1" },
                      { value: "h2", label: "Heading 2" },
                      { value: "h3", label: "Heading 3" },
                      { value: "blockquote", label: "Blockquote" },
                      { value: "codeBlock", label: "Code Block" },
                    ]}
                  />
                )}

                {hasTool("fontFamily") && (
                  <ToolbarIconDropdown
                    title="Font Family"
                    value={fontFamily}
                    onSelect={(val) => setSettings({ fontFamily: val as FontFamily })}
                    icon={
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6">
                        <path d="M3 13L7 3l4 10M4.5 9.5h5M11.5 13V7.5a1.5 1.5 0 0 1 3 0V13M11.5 10.5h3" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                    options={FONT_FAMILIES.map((f) => ({
                      value: f.value,
                      label: f.label,
                      group: f.category,
                      style: { fontFamily: f.css },
                    }))}
                  />
                )}

                {hasTool("fontSize") && (
                  <ToolbarIconDropdown
                    title="Font Size"
                    value={String(fontSize)}
                    onSelect={(val) => setSettings({ fontSize: Number(val) })}
                    icon={
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6">
                        <path d="M2 4h7M5.5 4v9M9.5 7.5h5M12 7.5V13" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                    options={FONT_SIZES.map((sz) => ({
                      value: String(sz),
                      label: `${sz} pt`,
                    }))}
                  />
                )}
              </div>
            </>
          )}

          {/* Character Marks: Bold, Italic, Underline, Strike, Highlight, Sup, Sub, Color, Clear */}
          {(hasTool("bold") ||
            hasTool("italic") ||
            hasTool("underline") ||
            hasTool("strike") ||
            hasTool("highlight") ||
            hasTool("superscript") ||
            hasTool("subscript") ||
            hasTool("textColor") ||
            hasTool("clearFormatting")) && (
            <>
              <span className="ps-toolbar-sep" />
              <div className="ps-toolbar-group">
                {hasTool("bold") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("bold") ? " is-active" : ""}`}
                    title="Bold (Ctrl+B)"
                    aria-label="Bold"
                    onClick={() => editor?.chain().focus().toggleBold().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <path d="M4.5 3h4.2a2.3 2.3 0 0 1 0 4.6H4.5V3zM4.5 7.6h4.8a2.4 2.4 0 0 1 0 4.8H4.5V7.6z" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}

                {hasTool("italic") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("italic") ? " is-active" : ""}`}
                    title="Italic (Ctrl+I)"
                    aria-label="Italic"
                    onClick={() => editor?.chain().focus().toggleItalic().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
                      <path d="M6.5 3h5M4.5 13h5M9.5 3l-3 10" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("underline") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("underline") ? " is-active" : ""}`}
                    title="Underline (Ctrl+U)"
                    aria-label="Underline"
                    onClick={() => editor?.chain().focus().toggleUnderline().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M4.5 3v4.5a3.5 3.5 0 0 0 7 0V3M3.5 13.5h9" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("strike") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("strike") ? " is-active" : ""}`}
                    title="Strikethrough"
                    aria-label="Strikethrough"
                    onClick={() => editor?.chain().focus().toggleStrike().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M2.5 8h11M10.5 4.5c0-1-1.1-1.8-2.5-1.8s-2.5.8-2.5 1.8c0 2 5 1.8 5 4.2 0 1.2-1.1 2-2.5 2s-2.5-.8-2.5-2" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("highlight") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("highlight") ? " is-active" : ""}`}
                    title="Highlight Text"
                    aria-label="Highlight Text"
                    onClick={() => editor?.chain().focus().toggleMark("highlight").run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M9.5 3l3.5 3.5-5.5 5.5H4V8.5L9.5 3zM3 13.5h10" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}

                {hasTool("superscript") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("superscript") ? " is-active" : ""}`}
                    title="Superscript"
                    aria-label="Superscript"
                    onClick={() => editor?.chain().focus().toggleMark("superscript").run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M3 6l5 6M8 6l-5 6M11 3.5h2.5v2H11v2h2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}

                {hasTool("subscript") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("subscript") ? " is-active" : ""}`}
                    title="Subscript"
                    aria-label="Subscript"
                    onClick={() => editor?.chain().focus().toggleMark("subscript").run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M3 4l5 6M8 4l-5 6M11 9.5h2.5v2H11v2h2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}

                {hasTool("textColor") && (
                  <label className="ps-tool-icon ps-tool-color" title="Text Color" aria-label="Text Color">
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M4.5 11L8 3l3.5 8M5.7 8.5h4.6" strokeLinecap="round" strokeLinejoin="round" />
                      <line x1="3" y1="13.5" x2="13" y2="13.5" stroke="var(--ps-accent)" strokeWidth="2.4" strokeLinecap="round" />
                    </svg>
                    <input
                      type="color"
                      className="ps-tool-color-input"
                      onChange={(e) =>
                        editor?.chain().focus().setMark("textStyle", { color: e.target.value }).run()
                      }
                    />
                  </label>
                )}

                {hasTool("clearFormatting") && (
                  <button
                    type="button"
                    className="ps-tool-icon"
                    title="Clear Formatting"
                    aria-label="Clear Formatting"
                    onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M4 3h8M8 3l-2.5 9M3 13l10-10" strokeLinecap="round" />
                    </svg>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Alignment & Justification: Left, Center, Right, Justify */}
          {(hasTool("alignLeft") ||
            hasTool("alignCenter") ||
            hasTool("alignRight") ||
            hasTool("alignJustify")) && (
            <>
              <span className="ps-toolbar-sep" />
              <div className="ps-toolbar-group">
                {hasTool("alignLeft") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${currentTextAlign() === "left" ? " is-active" : ""}`}
                    title="Align Left"
                    aria-label="Align Left"
                    onClick={() => setTextAlign("left")}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M2.5 3.5h11M2.5 6.5h7.5M2.5 9.5h11M2.5 12.5h6.5" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("alignCenter") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${currentTextAlign() === "center" ? " is-active" : ""}`}
                    title="Align Center"
                    aria-label="Align Center"
                    onClick={() => setTextAlign("center")}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M2.5 3.5h11M4.5 6.5h7M2.5 9.5h11M5 12.5h6" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("alignRight") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${currentTextAlign() === "right" ? " is-active" : ""}`}
                    title="Align Right"
                    aria-label="Align Right"
                    onClick={() => setTextAlign("right")}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M2.5 3.5h11M6 6.5h7.5M2.5 9.5h11M7 12.5h6.5" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("alignJustify") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${currentTextAlign() === "justify" ? " is-active" : ""}`}
                    title="Wrap / Justify Text"
                    aria-label="Justify Text"
                    onClick={() => setTextAlign("justify")}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h11" strokeLinecap="round" />
                    </svg>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Lists, Indentation Dropdown, Line Spacing Dropdown, Page Width Dropdown */}
          {(hasTool("bulletList") ||
            hasTool("orderedList") ||
            hasTool("blockquote") ||
            hasTool("indentation") ||
            hasTool("lineSpacing") ||
            hasTool("pageWidth")) && (
            <>
              <span className="ps-toolbar-sep" />
              <div className="ps-toolbar-group">
                {hasTool("bulletList") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("bulletList") ? " is-active" : ""}`}
                    title="Bullet List"
                    aria-label="Bullet List"
                    onClick={() => editor?.chain().focus().toggleBulletList().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <circle cx="3" cy="4" r="1" fill="currentColor" />
                      <circle cx="3" cy="8" r="1" fill="currentColor" />
                      <circle cx="3" cy="12" r="1" fill="currentColor" />
                      <path d="M6 4h7.5M6 8h7.5M6 12h7.5" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("orderedList") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("orderedList") ? " is-active" : ""}`}
                    title="Numbered List"
                    aria-label="Numbered List"
                    onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M2.5 3v3M2.5 8h1.5v1.5H2.5V11H4M6 4h7.5M6 8h7.5M6 12h7.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}

                {hasTool("blockquote") && (
                  <button
                    type="button"
                    className={`ps-tool-icon${editor?.isActive("blockquote") ? " is-active" : ""}`}
                    title="Blockquote"
                    aria-label="Blockquote"
                    onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M3 4v8M6.5 5h6.5M6.5 8h5M6.5 11h6.5" strokeLinecap="round" />
                    </svg>
                  </button>
                )}

                {hasTool("indentation") && (
                  <ToolbarIconDropdown
                    title="Paragraph Indentation"
                    value={indentStyle}
                    onSelect={(val) => setSettings({ indentStyle: val as IndentStyle })}
                    icon={
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M2.5 4l2.5 2-2.5 2M7 4.5h6.5M2.5 9.5h11M2.5 12.5h11" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                    options={INDENT_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                      sublabel: opt.desc,
                    }))}
                  />
                )}

                {hasTool("lineSpacing") && (
                  <ToolbarIconDropdown
                    title="Line Spacing"
                    value={String(leading)}
                    onSelect={(val) => setSettings({ leading: Number(val) })}
                    icon={
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M3.5 3v10M2 4.5L3.5 3 5 4.5M2 11.5L3.5 13 5 11.5M7.5 4h6M7.5 8h6M7.5 12h6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                    options={LINE_SPACINGS.map((sp) => ({
                      value: String(sp),
                      label: `${sp.toFixed(2).replace(/\.00$/, ".0")}×`,
                    }))}
                  />
                )}

                {hasTool("pageWidth") && (
                  <ToolbarIconDropdown
                    title="Page Column Width"
                    value={String(measure)}
                    onSelect={(val) => setSettings({ measure: Number(val) })}
                    icon={
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M2 8h12M4.5 5.5L2 8l2.5 2.5M11.5 5.5L14 8l-2.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                    options={COLUMN_WIDTHS.map((cw) => ({
                      value: String(cw.value),
                      label: cw.label,
                    }))}
                  />
                )}
              </div>
            </>
          )}

          {/* Insert Manuscript Elements: Scene Break, Footnote */}
          {(hasTool("sceneBreak") || hasTool("footnote")) && (
            <>
              <span className="ps-toolbar-sep" />
              <div className="ps-toolbar-group">
                {hasTool("sceneBreak") && (
                  <button
                    type="button"
                    className="ps-tool-icon"
                    title="Insert Page / Scene Break (* * *)"
                    aria-label="Insert Scene Break"
                    onClick={insertSceneBreak}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor">
                      <circle cx="4" cy="8" r="1.4" />
                      <circle cx="8" cy="8" r="1.4" />
                      <circle cx="12" cy="8" r="1.4" />
                    </svg>
                  </button>
                )}

                {hasTool("footnote") && (
                  <button
                    type="button"
                    className="ps-tool-icon"
                    title="Insert Footnote"
                    aria-label="Insert Footnote"
                    onClick={insertFootnote}
                  >
                    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M4 12V4h4.5M4 8h3.5M11.5 3.5v5M10 5l1.5-1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <span className="ps-toolbar-sep" />

        {/* View Toggles grouped together: Paragraph Numbers (if enabled), Focus Mode, Spellcheck Panel, and (i) Story Context Rail (Issue #9.7) */}
        <div className="ps-toolbar-group">
          {hasTool("lineNumbers") && (
            <button
              type="button"
              className={`ps-tool-icon${showLineNumbers ? " is-active" : ""}`}
              title="Toggle Paragraph Numbers"
              aria-label="Toggle Paragraph Numbers"
              aria-pressed={showLineNumbers}
              onClick={() => setSettings({ showLineNumbers: !showLineNumbers })}
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M2.5 3.5h1v3M2 6.5h2M2 10h2l-2 2.5h2M6.5 4.5h7M6.5 8h7M6.5 11.5h7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}

          <button
            type="button"
            className={`ps-tool-icon${focusMode ? " is-active" : ""}`}
            title="Toggle Focus Mode (F2) — Dim surrounding UI"
            aria-label="Toggle Focus Mode"
            aria-pressed={focusMode}
            onClick={() => setSettings({ focusMode: !focusMode })}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="8" cy="8" r="2.5" />
              <path d="M1.5 8c1.5-3.2 3.8-4.8 6.5-4.8s5 1.6 6.5 4.8c-1.5 3.2-3.8 4.8-6.5 4.8S3 11.2 1.5 8z" />
            </svg>
          </button>

          <button
            type="button"
            className={`ps-tool-icon${check.open ? " is-active" : ""}`}
            title={`Spell & Grammar Check (${check.issues.length} issue${check.issues.length === 1 ? "" : "s"})`}
            aria-label="Toggle Spell and Grammar Panel"
            onClick={() => check.setOpen(!check.open)}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3 10l2.5-6L8 10M3.8 8.2h3.4M9.5 10.5l2 2 3-3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <button
            type="button"
            className={`ps-tool-icon${showContextRail ? " is-active" : ""}`}
            title="Toggle Story Context Rail (Info)"
            aria-label="Toggle Story Context Rail"
            aria-pressed={showContextRail}
            onClick={() => setShowContextRail((r) => !r)}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="8" cy="8" r="6" />
              <line x1="8" y1="7.2" x2="8" y2="11.2" strokeLinecap="round" />
              <circle cx="8" cy="4.8" r="0.85" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </div>

        <div
          className="ps-autosave-indicator"
          data-status={autosave.saving ? "saving" : autosave.dirty ? "dirty" : "saved"}
          onClick={() => {
            if (!autoSave && autosave.dirty) {
              void saveChapterNow().then(() => toast.success("Chapter saved"));
            }
          }}
          style={!autoSave && autosave.dirty ? { cursor: "pointer" } : undefined}
          title={!autoSave ? "Click to save manually (Ctrl+S)" : undefined}
        >
          <span className="ps-autosave-dot" />
          <span>{!autoSave && autosave.dirty ? "Unsaved · Click to save" : autosaveLabel(autosave)}</span>
        </div>
      </div>

      {/* Main Editor Body + Context Rail */}
      <div className="ps-writing-body">
        <div
          className={`ps-editor-scroll${focusMode ? " ps-editor-focus" : ""}${showLineNumbers ? " ps-editor-linenumbers" : ""} ps-editor-indent-${indentStyle}`}
        >
          <div className="ps-editor-writing">
            {resolvedDomChildIdx != null && resolvedDomChildIdx >= 1 && (
              <style>{`
                .ps-editor[data-highlight-line="${resolvedDomChildIdx}"] .ProseMirror > *:nth-child(${resolvedDomChildIdx}) {
                  background: color-mix(in srgb, var(--ps-accent) 18%, transparent) !important;
                  outline: 2px solid var(--ps-accent) !important;
                  outline-offset: 4px !important;
                  border-radius: 6px !important;
                  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ps-accent) 12%, transparent) !important;
                  transition: background 0.18s ease, outline 0.18s ease;
                }
                .ps-editor-linenumbers .ps-editor[data-highlight-line="${resolvedDomChildIdx}"] .ProseMirror > *:nth-child(${resolvedDomChildIdx})::before {
                  color: var(--ps-accent) !important;
                  font-weight: 800 !important;
                  opacity: 1 !important;
                }
              `}</style>
            )}
            <div
              className="ps-editor"
              ref={editorDomRef}
              data-highlight-line={resolvedDomChildIdx ?? undefined}
            >
              <EditorContent editor={editor} />
              <MentionPopover
                entities={entities}
                containerRef={editorDomRef}
                onOpen={(id) => navigate(`/characters?entity=${encodeURIComponent(id)}`)}
              />
            </div>
          </div>
        </div>

        {showContextRail && (
          <>
            <div
              className="ps-mobile-rail-backdrop"
              onClick={() => setShowContextRail(false)}
              aria-hidden="true"
            />
            <ContextRail
              chapter={chapter}
              entities={entities}
              onOpenEntity={(id) => navigate(`/characters?entity=${encodeURIComponent(id)}`)}
            />
          </>
        )}

        {check.open && (
          <CheckPanel
            issues={check.issues}
            activeIndex={check.activeIndex}
            onNavigate={check.onNavigate}
            onApply={check.onApply}
            onDismiss={check.onDismiss}
            onAddToDictionary={check.onAddToDictionary}
            onClose={() => check.setOpen(false)}
          />
        )}
      </div>

      <div className="ps-writing-status">
        <span>{wordCount.toLocaleString()} words</span>
        <span>{sceneCount} scene{sceneCount === 1 ? "" : "s"}</span>
        <span>~{readingMinutes} min read</span>
        {showLineNumbers && <span>Line numbers on</span>}
        {focusMode && <span>Focus mode on</span>}
        <span className="ps-writing-status-note">{chapter.title}</span>
      </div>

      {renamingChapter && (
        <Modal
          open={renamingChapter}
          title="Rename Chapter"
          onClose={() => setRenamingChapter(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRenamingChapter(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  await renameChapter(chapter.id, chapterTitleDraft);
                  setRenamingChapter(false);
                  toast.success("Chapter renamed");
                }}
              >
                Save
              </Button>
            </>
          }
        >
          <Input
            label="Chapter Title"
            value={chapterTitleDraft}
            autoFocus
            onChange={(e) => setChapterTitleDraft(e.target.value)}
          />
        </Modal>
      )}
    </div>
  );
}
