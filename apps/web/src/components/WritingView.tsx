/**
 * WritingView — the manuscript editor surface with an OnlyOffice / Word-style
 * formatting toolbar, typography suite, line numbers, and focus mode.
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  EditorContent,
  usePubScriptEditor,
  type Editor,
  SCENE_BREAK,
  FOOTNOTE,
} from "@pubscript/editor";
import type { DocumentRef, AutosaveState } from "@pubscript/core";
import { Modal, Input, Button, toast } from "@pubscript/ui";
import { useProjectStore } from "../store/project-store.js";
import { useSettings, FONT_FAMILIES, type FontFamily } from "../store/settings.js";
import { ContextRail } from "../features/entities/ContextRail.js";
import { MentionPopover } from "../features/entities/MentionPopover.js";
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
  const flushAutosave = useProjectStore((s) => s.flushAutosave);
  const autosave = useProjectStore((s) => s.autosave);
  const entities = useProjectStore((s) => s.entities);
  const highlightedLine = useProjectStore((s) => s.highlightedLine);
  const highlightSeq = useProjectStore((s) => s.highlightSeq);
  const docExternalRev = useProjectStore((s) => s.docExternalRev);

  const fontFamily = useSettings((st) => st.fontFamily);
  const fontSize = useSettings((st) => st.fontSize);
  const leading = useSettings((st) => st.leading);
  const measure = useSettings((st) => st.measure);
  const showLineNumbers = useSettings((st) => st.showLineNumbers);
  const focusMode = useSettings((st) => st.focusMode);
  const setSettings = useSettings((st) => st.set);

  const [firstLineIndent, setFirstLineIndent] = useState(false);
  const [showContextRail, setShowContextRail] = useState(true);
  const [renamingChapter, setRenamingChapter] = useState(false);
  const [chapterTitleDraft, setChapterTitleDraft] = useState("");
  const [, setToolbarTick] = useState(0);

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

  // Sync content when the active chapter changes or when an AI suggestion edit is applied.
  useEffect(() => {
    if (!editor || !chapter) return;
    try {
      editor.commands.setContent(chapter.doc, { emitUpdate: false });
    } catch {
      /* ignore invalid intermediate content */
    }
  }, [editor, chapter?.id, docExternalRev]);

  // Scroll the highlighted 1-based line block into view when an AI suggestion targets it.
  // Visual highlighting uses CSS `:nth-child(N)` via `data-highlight-line` on `.ps-editor`
  // so ProseMirror's internal DOMObserver never strips the highlight class.
  useEffect(() => {
    const editorDom = editorDomRef.current;
    if (!editorDom || highlightedLine == null || highlightedLine < 1) return undefined;
    const pmRoot = editorDom.querySelector(".ProseMirror");
    if (!pmRoot) return undefined;

    const children = Array.from(pmRoot.children) as HTMLElement[];
    const targetEl = children[highlightedLine - 1];
    if (targetEl && typeof targetEl.scrollIntoView === "function") {
      targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    return undefined;
  }, [editor, highlightedLine, highlightSeq, docExternalRev, chapter?.id]);

  // Focus mode: dim every top-level block in .ProseMirror except the one
  // containing the active cursor selection.
  useEffect(() => {
    if (!editor) return;
    const editorDom = editorDomRef.current;
    if (!editorDom) return;

    const clearFocusClasses = () => {
      const pmRoot = editorDom.querySelector(".ProseMirror");
      if (!pmRoot) return;
      Array.from(pmRoot.children).forEach((child) => {
        child.classList.remove("ps-focus-active");
      });
    };

    if (!focusMode) {
      clearFocusClasses();
      return undefined;
    }

    const applyFocus = () => {
      const pmRoot = editorDom.querySelector(".ProseMirror");
      if (!pmRoot) return;
      let activeEl: HTMLElement | null = null;
      try {
        const pos = editor.state.selection.$from.pos;
        const domInfo = editor.view.domAtPos(pos);
        let node: Node | null = domInfo.node;
        if (node && node.nodeType === Node.TEXT_NODE) {
          node = node.parentElement;
        }
        while (node && node instanceof HTMLElement && node !== pmRoot) {
          if (node.parentElement === pmRoot) {
            activeEl = node;
            break;
          }
          node = node.parentElement;
        }
      } catch {
        /* ignore */
      }
      const children = Array.from(pmRoot.children) as HTMLElement[];
      if (!activeEl && children.length > 0) {
        activeEl = children[0]!;
      }
      children.forEach((child) => {
        child.classList.toggle("ps-focus-active", child === activeEl);
      });
    };

    editor.on("selectionUpdate", applyFocus);
    editor.on("update", applyFocus);
    applyFocus();
    return () => {
      editor.off("selectionUpdate", applyFocus);
      editor.off("update", applyFocus);
      clearFocusClasses();
    };
  }, [editor, focusMode]);

  // Keyboard shortcut: F2 toggles focus mode.
  useEffect(() => {
    const dom = editorDomRef.current;
    if (!dom) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        setSettings({ focusMode: !focusMode });
      }
    };
    dom.addEventListener("keydown", onKey);
    return () => dom.removeEventListener("keydown", onKey);
  }, [focusMode, setSettings]);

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
    editor
      .chain()
      .focus()
      .updateAttributes("paragraph", { textAlign: align })
      .updateAttributes("heading", { textAlign: align })
      .updateAttributes("blockquote", { textAlign: align })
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

  const handleStepFontSize = (delta: number) => {
    const next = Math.max(10, Math.min(36, fontSize + delta));
    setSettings({ fontSize: next });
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
          <button
            type="button"
            className="ps-tool-icon"
            title="New Chapter"
            aria-label="New Chapter"
            onClick={async () => {
              const ch = await createChapter();
              if (ch) toast.success(`Created ${ch.title}`);
            }}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M8 3v10M3 8h10" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className="ps-tool-icon"
            title="Rename Chapter"
            aria-label="Rename Chapter"
            onClick={() => {
              setChapterTitleDraft(chapter.title);
              setRenamingChapter(true);
            }}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z" strokeLinejoin="round" />
            </svg>
          </button>
          {chapters.length > 1 && (
            <button
              type="button"
              className="ps-tool-icon"
              title="Delete Current Chapter"
              aria-label="Delete Current Chapter"
              onClick={() => {
                void deleteChapter(chapter.id);
                toast.info(`Deleted ${chapter.title}`);
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>

        <span className="ps-toolbar-sep" />

        {/* History: Undo / Redo */}
        <div className="ps-toolbar-group">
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
        </div>

        <span className="ps-toolbar-sep" />

        {/* Typography: Paragraph Style, Font Family, Font Size */}
        <div className="ps-toolbar-group">
          <select
            className="ps-toolbar-select"
            title="Paragraph / Heading Style"
            aria-label="Paragraph Style"
            value={currentBlockStyle()}
            onChange={(e) => applyBlockStyle(e.target.value)}
          >
            <option value="paragraph">Normal Text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="blockquote">Blockquote</option>
            <option value="codeBlock">Code Block</option>
          </select>

          <select
            className="ps-toolbar-select ps-toolbar-font-select"
            title="Font Family"
            aria-label="Font Family"
            value={fontFamily}
            onChange={(e) => setSettings({ fontFamily: e.target.value as FontFamily })}
          >
            {(["Serif", "Display", "Sans-Serif", "Monospace"] as const).map((cat) => (
              <optgroup key={cat} label={cat}>
                {FONT_FAMILIES.filter((f) => f.category === cat).map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <select
            className="ps-toolbar-select ps-toolbar-size-select"
            title="Font Size"
            aria-label="Font Size"
            value={String(fontSize)}
            onChange={(e) => setSettings({ fontSize: Number(e.target.value) })}
          >
            {FONT_SIZES.map((sz) => (
              <option key={sz} value={String(sz)}>
                {sz} pt
              </option>
            ))}
          </select>

          <button
            type="button"
            className="ps-tool-icon"
            title="Decrease Font Size"
            aria-label="Decrease Font Size"
            onClick={() => handleStepFontSize(-1)}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2.5 12L6 4l3.5 8M3.7 9.5h4.6M11 8h3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            className="ps-tool-icon"
            title="Increase Font Size"
            aria-label="Increase Font Size"
            onClick={() => handleStepFontSize(1)}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2 12L5.5 4 9 12M3.2 9.5h4.6M12.2 6v4M10.2 8h4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        <span className="ps-toolbar-sep" />

        {/* Character Marks: Bold, Italic, Underline, Strike, Highlight, Sup, Sub, Color, Clear */}
        <div className="ps-toolbar-group">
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
        </div>

        <span className="ps-toolbar-sep" />

        {/* Alignment & Justification: Left, Center, Right, Justify */}
        <div className="ps-toolbar-group">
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

          <button
            type="button"
            className={`ps-tool-icon${currentTextAlign() === "justify" ? " is-active" : ""}`}
            title="Justify Text"
            aria-label="Justify Text"
            onClick={() => setTextAlign("justify")}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h11" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <span className="ps-toolbar-sep" />

        {/* Lists, First-line Indent, Line Spacing, Column Width */}
        <div className="ps-toolbar-group">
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

          <button
            type="button"
            className={`ps-tool-icon${firstLineIndent ? " is-active" : ""}`}
            title="First-Line Book Paragraph Indent"
            aria-label="First-Line Paragraph Indent"
            onClick={() => setFirstLineIndent((v) => !v)}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2.5 4l2.5 2-2.5 2M7 4.5h6.5M2.5 9.5h11M2.5 12.5h11" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <label className="ps-toolbar-icon-select" title="Line Spacing (Leading)">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3.5 3v10M2 4.5L3.5 3 5 4.5M2 11.5L3.5 13 5 11.5M7.5 4h6M7.5 8h6M7.5 12h6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <select
              className="ps-toolbar-select ps-toolbar-compact-select"
              aria-label="Line Spacing"
              value={String(leading)}
              onChange={(e) => setSettings({ leading: Number(e.target.value) })}
            >
              {LINE_SPACINGS.map((sp) => (
                <option key={sp} value={String(sp)}>
                  {sp.toFixed(2).replace(/\.00$/, ".0")}×
                </option>
              ))}
            </select>
          </label>

          <label className="ps-toolbar-icon-select" title="Page Column Width">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2 8h12M4.5 5.5L2 8l2.5 2.5M11.5 5.5L14 8l-2.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <select
              className="ps-toolbar-select ps-toolbar-compact-select"
              aria-label="Column Width"
              value={String(measure)}
              onChange={(e) => setSettings({ measure: Number(e.target.value) })}
            >
              {COLUMN_WIDTHS.map((cw) => (
                <option key={cw.value} value={String(cw.value)}>
                  {cw.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <span className="ps-toolbar-sep" />

        {/* Insert Manuscript Elements: Scene Break, Divider, Footnote */}
        <div className="ps-toolbar-group">
          <button
            type="button"
            className="ps-tool-icon"
            title="Insert Scene Break (* * *)"
            aria-label="Insert Scene Break"
            onClick={insertSceneBreak}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor">
              <circle cx="4" cy="8" r="1.4" />
              <circle cx="8" cy="8" r="1.4" />
              <circle cx="12" cy="8" r="1.4" />
            </svg>
          </button>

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
        </div>

        <span className="ps-toolbar-sep" />

        {/* View Toggles: Line Numbers, Focus Mode, Spellcheck Panel, Context Rail */}
        <div className="ps-toolbar-group">
          <button
            type="button"
            className={`ps-tool-icon${showLineNumbers ? " is-active" : ""}`}
            title="Toggle Line Numbers"
            aria-label="Toggle Line Numbers"
            aria-pressed={showLineNumbers}
            onClick={() => setSettings({ showLineNumbers: !showLineNumbers })}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2.5 3.5h1v3M2 6.5h2M2 10h2l-2 2.5h2M6.5 4.5h7M6.5 8h7M6.5 11.5h7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <button
            type="button"
            className={`ps-tool-icon${focusMode ? " is-active" : ""}`}
            title="Toggle Focus Mode (F2) — Dim surrounding paragraphs"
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
            title="Toggle Story Context Rail"
            aria-label="Toggle Story Context Rail"
            onClick={() => setShowContextRail((r) => !r)}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
              <line x1="10" y1="2.5" x2="10" y2="13.5" />
            </svg>
          </button>
        </div>

        <div
          className="ps-autosave-indicator"
          data-status={autosave.saving ? "saving" : autosave.dirty ? "dirty" : "saved"}
        >
          <span className="ps-autosave-dot" />
          <span>{autosaveLabel(autosave)}</span>
        </div>
      </div>

      {/* Main Editor Body + Context Rail */}
      <div className="ps-writing-body">
        <div
          className={`ps-editor-scroll${focusMode ? " ps-editor-focus" : ""}${showLineNumbers || highlightedLine != null ? " ps-editor-linenumbers" : ""}${firstLineIndent ? " ps-editor-indent" : ""}`}
        >
          <div className="ps-editor-writing">
            {highlightedLine != null && highlightedLine >= 1 && (
              <style>{`
                .ps-editor[data-highlight-line="${highlightedLine}"] .ProseMirror > *:nth-child(${highlightedLine}) {
                  background: color-mix(in srgb, var(--ps-accent) 24%, transparent) !important;
                  outline: 2px solid var(--ps-accent) !important;
                  outline-offset: 4px !important;
                  border-radius: 6px !important;
                  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ps-accent) 14%, transparent) !important;
                  transition: background 0.18s ease, outline 0.18s ease;
                }
                .ps-editor-linenumbers .ps-editor[data-highlight-line="${highlightedLine}"] .ProseMirror > *:nth-child(${highlightedLine})::before {
                  color: var(--ps-accent) !important;
                  font-weight: 800 !important;
                  opacity: 1 !important;
                }
              `}</style>
            )}
            <div
              className="ps-editor"
              ref={editorDomRef}
              data-highlight-line={highlightedLine ?? undefined}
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
          <ContextRail
            chapter={chapter}
            entities={entities}
            onOpenEntity={(id) => navigate(`/characters?entity=${encodeURIComponent(id)}`)}
          />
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
