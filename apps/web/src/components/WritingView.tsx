/**
 * WritingView — the editor surface for a single chapter.
 *
 * Wires the TipTap editor (`packages/editor`) to the project store:
 *   - loads the active chapter's document into the editor,
 *   - syncs content when the chapter changes,
 *   - debounces every edit through the storage adapter via `scheduleSave`,
 *   - shows word count, scene count, and an autosave indicator.
 */
import { useEffect } from "react";
import { EditorContent, usePubScriptEditor, type Editor, SCENE_BREAK } from "@pubscript/editor";
import type { DocumentRef, AutosaveState } from "@pubscript/core";
import { useProjectStore } from "../store/project-store.js";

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
  if (status.dirty) return "Unsaved changes";
  if (!status.lastSavedAt) return "Not saved yet";
  const seconds = Math.max(0, Math.round((Date.now() - new Date(status.lastSavedAt).getTime()) / 1000));
  return `Saved ${seconds}s ago`;
}

interface WritingViewProps {
  /** Fired when the user picks a different chapter from the nav. */
  onChapterChange?: (id: string) => void;
}

export function WritingView({ onChapterChange }: WritingViewProps) {
  const project = useProjectStore((s) => s.project);
  const chapters = useProjectStore((s) => s.chapters);
  const activeChapterId = useProjectStore((s) => s.activeChapterId);
  const selectChapter = useProjectStore((s) => s.selectChapter);
  const scheduleSave = useProjectStore((s) => s.scheduleSave);
  const flushAutosave = useProjectStore((s) => s.flushAutosave);
  const autosave = useProjectStore((s) => s.autosave);

  const chapter = chapters.find((c) => c.id === activeChapterId) ?? null;
  const projectId = project?.id ?? null;

  const { editor } = usePubScriptEditor({
    // Pass the full ProseMirror doc (`{ type: "doc", content }`), not the bare
    // `content` array — TipTap/ProseMirror cannot build a doc node from a bare
    // array, which would leave `doc.type` undefined and crash `EditorState.create`.
    ...(chapter ? { content: chapter.doc } : {}),
    onUpdate: (ed) => {
      if (!chapter || !projectId) return;
      const json = ed.getJSON().content;
      const ref: DocumentRef = {
        id: chapter.id,
        projectId,
        title: chapter.title,
        doc: { type: "doc", content: json },
        rev: chapter.rev,
      };
      scheduleSave(ref);
    },
  });

  // Sync content when the active chapter changes. emitUpdate:false keeps this
  // from re-entering onUpdate (which would otherwise re-save what we just loaded).
  useEffect(() => {
    if (!editor || !chapter) return;
    editor.commands.setContent(chapter.doc, { emitUpdate: false });
    editor.commands.focus();
  }, [editor, chapter?.id]);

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

  return (
    <div className="ps-writing">
      <div className="ps-writing-toolbar">
        <label className="ps-chapter-select">
          <span className="ps-chapter-select-label">Chapter</span>
          <select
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
        </label>
        <div className="ps-autosave-indicator" data-status={autosave.saving ? "saving" : autosave.dirty ? "dirty" : "saved"}>
          <span className="ps-autosave-dot" />
          <span>{autosaveLabel(autosave)}</span>
        </div>
      </div>

      <div className="ps-content ps-editor-writing">
        <div className="ps-editor">
          <EditorContent editor={editor} />
        </div>
      </div>

      <div className="ps-writing-status">
        <span>{wordCount.toLocaleString()} words</span>
        <span>{sceneCount} scene{sceneCount === 1 ? "" : "s"}</span>
        <span className="ps-writing-status-note">{chapter.title}</span>
      </div>
    </div>
  );
}
