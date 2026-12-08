import { Badge, Button, toast } from "@pubscript/ui";
import { useProjectStore } from "../store/project-store.js";
import type { SurfaceKind } from "../features/ai/auto-entity.js";

interface SurfaceSuggestionsTrayProps {
  surface: SurfaceKind;
}

export function SurfaceSuggestionsTray({ surface }: SurfaceSuggestionsTrayProps) {
  const allSuggestions = useProjectStore((s) => s.surfaceSuggestions);
  const acceptSurfaceSuggestion = useProjectStore((s) => s.acceptSurfaceSuggestion);
  const denySurfaceSuggestion = useProjectStore((s) => s.denySurfaceSuggestion);
  const moveSurfaceSuggestionToNotes = useProjectStore(
    (s) => s.moveSurfaceSuggestionToNotes,
  );

  const items = allSuggestions.filter((s) => s.surface === surface);
  if (items.length === 0) return null;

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
        {items.map((sg) => (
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
          </div>
        ))}
      </div>
    </section>
  );
}
