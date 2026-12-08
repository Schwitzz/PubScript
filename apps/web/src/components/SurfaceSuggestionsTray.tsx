import { useState } from "react";
import { Badge, Button, toast } from "@pubscript/ui";
import { useProjectStore } from "../store/project-store.js";
import type { SurfaceKind, SurfaceSuggestion } from "../features/ai/auto-entity.js";

interface SurfaceSuggestionsTrayProps {
  surface: SurfaceKind;
}

interface MergeOption {
  id: string;
  label: string;
}

export function SurfaceSuggestionsTray({ surface }: SurfaceSuggestionsTrayProps) {
  const allSuggestions = useProjectStore((s) => s.surfaceSuggestions);
  const entities = useProjectStore((s) => s.entities);
  const plotBeats = useProjectStore((s) => s.plotBeats);
  const board = useProjectStore((s) => s.board);
  const acceptSurfaceSuggestion = useProjectStore((s) => s.acceptSurfaceSuggestion);
  const mergeSurfaceSuggestion = useProjectStore((s) => s.mergeSurfaceSuggestion);
  const denySurfaceSuggestion = useProjectStore((s) => s.denySurfaceSuggestion);
  const moveSurfaceSuggestionToNotes = useProjectStore(
    (s) => s.moveSurfaceSuggestionToNotes,
  );

  const [mergingId, setMergingId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>("");

  const items = allSuggestions.filter((s) => s.surface === surface);
  if (items.length === 0) return null;

  const getMergeOptions = (sg: SurfaceSuggestion): MergeOption[] => {
    if (surface === "entities") {
      return entities
        .filter((e) => {
          if (sg.targetType === "character") return !("fields" in e) && !("body" in e);
          return "fields" in e;
        })
        .map((e) => ({
          id: e.id,
          label: "name" in e ? e.name || "Untitled" : e.body.slice(0, 36) || "Note",
        }));
    }
    if (surface === "plot" || surface === "timeline") {
      return plotBeats.map((b) => ({
        id: b.id,
        label: `Act ${b.act}: ${b.title || "Untitled beat"}`,
      }));
    }
    return (board?.nodes ?? []).map((n) => ({
      id: n.id,
      label: String(n.data?.title ?? n.data?.text ?? n.type),
    }));
  };

  const openMergePicker = (sg: SurfaceSuggestion, options: MergeOption[]) => {
    const lowerTitle = sg.title.trim().toLowerCase();
    const best =
      options.find((o) => o.label.toLowerCase().includes(lowerTitle)) ??
      options.find((o) => lowerTitle.includes(o.label.toLowerCase())) ??
      options[0];
    setMergingId(sg.id);
    setMergeTargetId(best?.id ?? "");
  };

  return (
    <section
      className="ps-surface-suggestions"
      aria-label={`AI Suggestions for ${surface}`}
    >
      <div className="ps-surface-suggestions-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong>Auto-Entity Suggestions</strong>
          <Badge variant="accent">{String(items.length)}</Badge>
        </div>
      </div>
      <div className="ps-surface-suggestions-grid">
        {items.map((sg) => {
          const mergeOptions = getMergeOptions(sg);
          const isMerging = mergingId === sg.id;

          return (
            <div key={sg.id} className="ps-surface-suggestion-card">
              <div className="ps-surface-suggestion-top">
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Badge variant={sg.action === "revise" ? "warning" : "success"}>
                    {sg.action === "revise" ? "Revision" : "New"}
                  </Badge>
                  <Badge variant="neutral">{sg.targetType}</Badge>
                  <strong className="ps-surface-suggestion-title">{sg.title}</strong>
                </div>
              </div>
              <p className="ps-surface-suggestion-summary">{sg.summary}</p>
              {sg.rationale && (
                <div className="ps-surface-suggestion-rationale">{sg.rationale}</div>
              )}

              {isMerging ? (
                <div className="ps-surface-merge-box">
                  <select
                    className="ps-select ps-select-sm"
                    aria-label={`Merge "${sg.title}" into existing item`}
                    value={mergeTargetId}
                    onChange={(e) => setMergeTargetId(e.target.value)}
                    style={{ width: "100%" }}
                  >
                    {mergeOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: "flex", gap: 6 }}>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!mergeTargetId}
                      onClick={async () => {
                        const targetLabel =
                          mergeOptions.find((o) => o.id === mergeTargetId)?.label ?? "existing item";
                        const ok = await mergeSurfaceSuggestion(sg.id, mergeTargetId);
                        if (ok) {
                          setMergingId(null);
                          setMergeTargetId("");
                          toast.success(`Merged "${sg.title}" into ${targetLabel}`);
                        }
                      }}
                    >
                      Confirm Merge
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setMergingId(null);
                        setMergeTargetId("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="ps-surface-suggestion-actions">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={async () => {
                      const ok = await acceptSurfaceSuggestion(sg.id);
                      if (ok) toast.success(`Accepted: ${sg.title}`);
                    }}
                  >
                    Accept
                  </Button>
                  {mergeOptions.length > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openMergePicker(sg, mergeOptions)}
                    >
                      Merge…
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const ok = await moveSurfaceSuggestionToNotes(sg.id);
                      if (ok) toast.info(`Moved "${sg.title}" to Notes`);
                    }}
                  >
                    Move to Notes
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      denySurfaceSuggestion(sg.id);
                      toast.info(`Dismissed: ${sg.title}`);
                    }}
                  >
                    Deny
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
