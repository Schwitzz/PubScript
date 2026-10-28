/**
 * CheckPanel — the review panel for spell and grammar issues.
 *
 * Sits alongside the editor and lists every flagged span with its
 * suggestions. The user can:
 *   - filter by kind (all / spelling / grammar),
 *   - click a word to jump to it in the document,
 *   - apply a suggestion (replaces the flagged span),
 *   - dismiss an issue (adds it to the session ignore list),
 *   - add a word to the personal dictionary.
 */
import { useMemo, useState } from "react";
import type { CheckedIssue } from "@pubscript/editor";

type Filter = "all" | "spelling" | "grammar";

interface CheckPanelProps {
  issues: CheckedIssue[];
  activeIndex: number | null;
  onNavigate: (issue: CheckedIssue) => void;
  onApply: (issue: CheckedIssue, replacement: string) => void;
  onDismiss: (issue: CheckedIssue) => void;
  onAddToDictionary: (word: string) => void;
  onClose: () => void;
}

const KIND_LABEL: Record<string, string> = {
  spelling: "Spelling",
  grammar: "Grammar",
};

const KIND_CLASS: Record<string, string> = {
  spelling: "ps-sev-spelling",
  grammar: "ps-sev-grammar",
};

export function CheckPanel({
  issues,
  activeIndex,
  onNavigate,
  onApply,
  onDismiss,
  onAddToDictionary,
  onClose,
}: CheckPanelProps) {
  const [filter, setFilter] = useState<Filter>("all");

  const filtered = useMemo(() => {
    if (filter === "all") return issues;
    return issues.filter((i) => i.kind === filter);
  }, [issues, filter]);

  const counts = useMemo(
    () => ({
      all: issues.length,
      spelling: issues.filter((i) => i.kind === "spelling").length,
      grammar: issues.filter((i) => i.kind === "grammar").length,
    }),
    [issues],
  );

  return (
    <div className="ps-check">
      <div className="ps-check-head">
        <div className="ps-check-title">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M9 11l3 3L22 4" />
            <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
          </svg>
          <span>Review</span>
        </div>
        <button className="ps-icon-btn" onClick={onClose} aria-label="Close review panel" title="Close">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      {issues.length === 0 ? (
        <div className="ps-check-empty">
          <div className="ps-check-empty-icon">✓</div>
          <p>No issues found</p>
          <span className="ps-check-empty-hint">
            {filter !== "all" ? "Try a different filter" : "Your text looks clean."}
          </span>
        </div>
      ) : (
        <>
          <div className="ps-check-filters">
            {([["all", "All"], ["spelling", "Spelling"], ["grammar", "Grammar"]] as const).map(
              ([key, label]) => (
                <button
                  key={key}
                  className={"ps-check-filter" + (filter === key ? " active" : "")}
                  onClick={() => setFilter(key)}
                >
                  {label}
                  <span className="ps-check-filter-count">{counts[key]}</span>
                </button>
              ),
            )}
          </div>

          <div className="ps-check-list">
            {filtered.map((issue) => {
              const isActive = activeIndex !== null && issues[activeIndex] === issue;
              return (
                <div
                  key={issue.id}
                  className={"ps-check-item" + (isActive ? " active" : "")}
                >
                  <div className="ps-check-item-head">
                    <span className={`ps-badge ${KIND_CLASS[issue.kind] ?? "ps-sev-unknown"}`}>
                      {KIND_LABEL[issue.kind] ?? "Issue"}
                    </span>
                    <button
                      className="ps-check-word"
                      onClick={() => onNavigate(issue)}
                      title="Jump to in document"
                    >
                      <code>{issue.text}</code>
                    </button>
                  </div>
                  {issue.message && (
                    <p className="ps-check-message">{issue.message}</p>
                  )}
                  {issue.replacements.length > 0 && (
                    <div className="ps-check-suggestions">
                      {issue.replacements.map((r) => (
                        <button
                          key={r}
                          className="ps-check-suggestion"
                          onClick={() => onApply(issue, r)}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="ps-check-actions">
                    <button
                      className="ps-check-link"
                      onClick={() => onAddToDictionary(issue.text)}
                    >
                      Add to dictionary
                    </button>
                    <button
                      className="ps-check-link"
                      onClick={() => onDismiss(issue)}
                    >
                      Ignore
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
