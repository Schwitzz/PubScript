import { Tabs, Badge, Button, EmptyState } from "@pubscript/ui";

const CHARACTERS = [
  { id: "c1", name: "Mara Vell", role: "Protagonist", kind: "Human" },
  { id: "c2", name: "Old Corvin", role: "Mentor", kind: "Human" },
  { id: "c3", name: "The Cartographer", role: "Antagonist", kind: "Unknown" },
];

export function Characters() {
  return (
    <div className="ps-content">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>Characters</h1>
        <Button variant="primary">+ New character</Button>
      </div>

      <Tabs
        defaultActive="characters"
        tabs={[
          {
            id: "characters",
            label: "All",
            badge: CHARACTERS.length,
            content: (
              <div style={{ display: "grid", gap: 10 }}>
                {CHARACTERS.map((c) => (
                  <div key={c.id} className="ps-settings-row" style={{ cursor: "pointer" }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{c.name}</div>
                      <div className="ps-settings-desc">{c.role}</div>
                    </div>
                    <Badge variant="accent">{c.kind}</Badge>
                  </div>
                ))}
              </div>
            ),
          },
          {
            id: "locations",
            label: "Locations",
            content: <EmptyState icon="📍" title="Locations" description="Locations appear here once added to a chapter." />,
          },
          {
            id: "factions",
            label: "Factions",
            content: <EmptyState icon="🏳️" title="No factions yet" description="Group characters into factions to track loyalties." />,
          },
        ]}
      />
    </div>
  );
}
