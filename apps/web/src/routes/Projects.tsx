import { Badge, Button, EmptyState } from "@pubscript/ui";

const PROJECTS = [
  { id: "p1", title: "The Silent Cartographer", words: 47_200, status: "Draft" },
  { id: "p2", title: "Anthology of Tides", words: 12_400, status: "Planning" },
];

export function Projects() {
  return (
    <div className="ps-content">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>Projects</h1>
        <Button variant="primary">+ New project</Button>
      </div>

      <div style={{ display: "grid", gap: 12 }}>
        {PROJECTS.map((p) => (
          <div key={p.id} className="ps-settings-row" style={{ cursor: "pointer" }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{p.title}</div>
              <div className="ps-settings-desc">{p.words.toLocaleString()} words</div>
            </div>
            <Badge variant="accent">{p.status}</Badge>
          </div>
        ))}
      </div>

      <EmptyState
        icon="📚"
        title="No more projects"
        description="Start a new manuscript or open an existing one."
      />
    </div>
  );
}
