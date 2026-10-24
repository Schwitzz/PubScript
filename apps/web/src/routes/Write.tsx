import { useMemo } from "react";
import { useSettings } from "../store/settings.js";

export function Write() {
  const wordCountGoal = useSettings((s) => s.wordCountGoal);
  const showLineNumbers = useSettings((s) => s.showLineNumbers);

  const content = `# Chapter One\n\nThe harbor mist clung to the docks like a held breath. Mara set down her satchel and watched the gulls wheel against the grey sky…\n\n(This is a placeholder for the ProseMirror editor. CHUNK #1 establishes the shell; the rich-text editor lands in a later chunk.)`;

  const lines = useMemo(() => content.split("\n"), [content]);
  const words = useMemo(() => content.trim().split(/\s+/).filter(Boolean).length, [content]);
  const pct = Math.min(100, Math.round((words / wordCountGoal) * 100));

  return (
    <div className="ps-content">
      <input
        type="text"
        defaultValue="Chapter One"
        style={{
          fontSize: 28,
          fontWeight: 700,
          border: "none",
          background: "transparent",
          color: "var(--ps-text)",
          marginBottom: 16,
          width: "100%",
        }}
      />

      {showLineNumbers && (
        <div style={{ display: "flex", textAlign: "right", color: "var(--ps-text-muted)", userSelect: "none", paddingRight: 8, marginBottom: 4 }}>
          {lines.map((_, i) => (
            <span key={i} style={{ fontFamily: "var(--ps-font-mono)", fontSize: 12 }}>{i + 1}</span>
          ))}
        </div>
      )}

      <textarea
        defaultValue={content}
        spellCheck={false}
        style={{
          width: "100%",
          minHeight: 480,
          resize: "vertical",
          background: "var(--ps-surface)",
          color: "var(--ps-text)",
          border: "1px solid var(--ps-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ps-font-body)",
          fontSize: 17,
          lineHeight: 1.75,
        }}
      />

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16, fontSize: 13, color: "var(--ps-text-muted)" }}>
        <span>{words.toLocaleString()} words</span>
        <div style={{ flex: 1, height: 6, background: "var(--ps-surface-2)", borderRadius: 3, overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: "var(--ps-accent)", transition: "width 0.3s" }} />
        </div>
        <span>{pct}% of {wordCountGoal.toLocaleString()} goal</span>
      </div>
    </div>
  );
}
