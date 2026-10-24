import { Badge } from "@pubscript/ui";

const ACTS = [
  { act: "Act I — Setup", beats: ["The world as it is", "The inciting incident", "Crossing the threshold"] },
  { act: "Act II — Confrontation", beats: ["Rising action", "The midpoint reversal", "All is lost"] },
  { act: "Act III — Resolution", beats: ["The climax", "The new equilibrium"] },
];

export function Plot() {
  return (
    <div className="ps-content">
      <h1 style={{ margin: "0 0 16px", fontSize: 24 }}>Plot</h1>
      {ACTS.map((a) => (
        <section key={a.act} style={{ marginBottom: 28 }}>
          <h2 style={{ fontSize: 18, display: "flex", alignItems: "center", gap: 10 }}>
            {a.act} <Badge variant="neutral">{String(a.beats.length)}</Badge>
          </h2>
          <ul style={{ fontFamily: "var(--ps-font-body)", lineHeight: 2, margin: 0, paddingLeft: 20 }}>
            {a.beats.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
