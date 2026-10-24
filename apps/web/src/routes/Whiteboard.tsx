import { Button } from "@pubscript/ui";

const CARDS = [
  { id: "w1", title: "The lost map", note: "Mara inherits a map with no destination.", x: 0 },
  { id: "w2", title: "The harbor", note: "Where the story begins.", x: 240 },
  { id: "w3", title: "The Cartographer", note: "Knows more than they say.", x: 480 },
];

export function Whiteboard() {
  return (
    <div className="ps-content">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>Whiteboard</h1>
        <Button variant="primary">+ Add card</Button>
      </div>
      <div style={{ display: "flex", gap: 16, overflowX: "auto", paddingBottom: 12 }}>
        {CARDS.map((c) => (
          <div key={c.id} className="ps-modal" style={{ width: 220, height: 160, flexShrink: 0, cursor: "grab", position: "relative", transform: "none", top: "auto", left: "auto", boxShadow: "0 4px 16px rgba(0,0,0,0.2)" }}>
            <div className="ps-modal-body" style={{ padding: 14 }}>
              <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>{c.title}</h3>
              <p style={{ margin: 0, fontSize: 13, color: "var(--ps-text-muted)" }}>{c.note}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
