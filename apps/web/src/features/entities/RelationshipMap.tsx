/**
 * RelationshipMap — a lightweight force-directed SVG graph of a character's
 * relationships.
 *
 * Pure SVG, no external graphing dependency. A small simulation runs once when
 * the node set changes to compute stable positions; edges are drawn as lines
 * and nodes as labelled circles. Non-character entities are ignored.
 */
import type { Character, Entity } from "@pubscript/core";

interface Node {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const WIDTH = 520;
const HEIGHT = 320;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };

/** Extract the characters from a list of entities. */
function characters(entities: Entity[]): Character[] {
  return entities.filter((e): e is Character => "relationships" in e && e.name.length > 0);
}

/** Human label for a node in the graph. */
function nodeLabel(e: Entity): string {
  if ("fields" in e) return e.name;
  if ("body" in e) return e.body.slice(0, 12) || "Note";
  return e.name;
}

/** Run a simple force simulation for a fixed number of steps to lay out nodes. */
function layout(nodes: Node[], iterations = 240): Node[] {
  const REPULSION = 2600;
  const CENTER_FORCE = 0.004;
  const DAMPING = 0.85;
  const PAD = 40;

  for (let iter = 0; iter < iterations; iter++) {
    for (const a of nodes) {
      a.vx = 0;
      a.vy = 0;
    }
    // Pairwise repulsion.
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let dist2 = dx * dx + dy * dy;
        if (dist2 < 1) {
          dx = (Math.random() - 0.5) * 2;
          dy = (Math.random() - 0.5) * 2;
          dist2 = dx * dx + dy * dy || 1;
        }
        const force = REPULSION / dist2;
        const dist = Math.sqrt(dist2);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }
    // Center gravity.
    for (const n of nodes) {
      n.vx += (CENTER.x - n.x) * CENTER_FORCE;
      n.vy += (CENTER.y - n.y) * CENTER_FORCE;
    }
    // Integrate + clamp to padding.
    for (const n of nodes) {
      n.vx *= DAMPING;
      n.vy *= DAMPING;
      n.x += n.vx;
      n.y += n.vy;
      n.x = Math.max(PAD, Math.min(WIDTH - PAD, n.x));
      n.y = Math.max(PAD, Math.min(HEIGHT - PAD, n.y));
    }
  }
  return nodes;
}

const CHARACTER_COLOR = "#8b5cf6";
const RELATED_COLOR = "#38bdf8";

interface RelationshipMapProps {
  entities: Entity[];
  /** The character whose relationships are centered in the graph. */
  focusId?: string;
}

export function RelationshipMap({ entities, focusId }: RelationshipMapProps) {
  const chars = characters(entities);

  // Build the node/edge set. Start from the focus character (or the first
  // character) and include everyone it is directly related to.
  const focus = focusId ? chars.find((c) => c.id === focusId) : chars[0];
  const focusChars = focus ? [focus] : chars;

  const nodeIds = new Set<string>();
  const edges: Array<[string, string]> = [];
  for (const c of focusChars) {
    nodeIds.add(c.id);
    for (const r of c.relationships) {
      nodeIds.add(r.targetId);
      edges.push([c.id, r.targetId]);
    }
  }

  // Seed positions on a circle, then simulate.
  const seeded: Node[] = [...nodeIds].map((id, i) => {
    const angle = (2 * Math.PI * i) / Math.max(1, nodeIds.size);
    const label = nodeLabel(entities.find((e) => e.id === id)!) || id.slice(0, 6);
    return {
      id,
      label,
      color: id === focus?.id ? CHARACTER_COLOR : RELATED_COLOR,
      x: CENTER.x + Math.cos(angle) * 110,
      y: CENTER.y + Math.sin(angle) * 70,
      vx: 0,
      vy: 0,
    };
  });

  const laidOut = layout(seeded);
  const pos = new Map(laidOut.map((n) => [n.id, n]));

  if (laidOut.length === 0) {
    return (
      <div className="ps-relationship-map-empty">
        {focusChars.length === 0
          ? "No characters yet."
          : "Select a character to map its relationships."}
      </div>
    );
  }

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="ps-relationship-svg" role="img" aria-label="Relationship map">
      <g>
        {edges.map(([from, to], i) => {
          const a = pos.get(from);
          const b = pos.get(to);
          if (!a || !b) return null;
          return <line key={`e-${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="ps-rel-edge" />;
        })}
      </g>
      <g>
        {laidOut.map((n) => (
          <g key={n.id}>
            <circle cx={n.x} cy={n.y} r={14} fill={n.color} className="ps-rel-node" />
            <text x={n.x} y={n.y + 3} textAnchor="middle" className="ps-rel-node-label">
              {n.label.length > 8 ? n.label.slice(0, 7) + "…" : n.label}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
