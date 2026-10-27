/**
 * Story whiteboard — a free-form canvas for connecting story elements.
 *
 * Built on React Flow v11. Renders `FlowNode`s of several kinds
 * (character, world, chapter, note, image, group) with draggable handles for
 * creating typed edges. All changes are persisted through the project store's
 * board actions.
 */
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  type NodeProps,
  type Edge,
  type Connection,
  type NodeChange,
  applyNodeChanges,
} from "reactflow";
import "reactflow/dist/base.css";
import "reactflow/dist/style.css";

import { createUlid } from "@pubscript/core";
import type { FlowNode, FlowEdge, Entity, PlotBeat } from "@pubscript/core";
import { Button } from "@pubscript/ui";
import { useCallback, useMemo, useState } from "react";
import { useProjectStore } from "../store/project-store.js";

/* ------------------------------------------------------------------ */
/* Custom node views                                                 */
/* ------------------------------------------------------------------ */

interface NodeData {
  title?: string;
  body?: string;
  role?: string;
  kind?: string;
  [key: string]: unknown;
}

/** A human-readable label for an entity, regardless of its kind. */
function entityLabel(e: Entity): string {
  if ("name" in e) return e.name;
  return (e.body || "Untitled note").slice(0, 40);
}

function BaseNode({ data, type }: NodeProps<NodeData>) {
  const linked: string | undefined =
    (data.entityId as string | undefined) ||
    (data.chapterId as string | undefined) ||
    (data.beatId as string | undefined);
  return (
    <div className={`wf-node wf-node--${type}${linked ? " wf-node--linked" : ""}`}>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <div className="wf-node__type">{type}</div>
      <div className="wf-node__title">{data.title || "Untitled"}</div>
      {data.body && <div className="wf-node__body">{data.body}</div>}
      {linked && <span className="wf-node__badge">linked</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toolbar                                                           */
/* ------------------------------------------------------------------ */

const NODE_TYPES = {
  character: BaseNode,
  world: BaseNode,
  chapter: BaseNode,
  note: BaseNode,
  image: BaseNode,
  group: BaseNode,
};

const ADDABLE: Array<{ type: FlowNode["type"]; label: string; icon: string }> = [
  { type: "character", label: "Character", icon: "👤" },
  { type: "world", label: "World", icon: "🌍" },
  { type: "chapter", label: "Chapter", icon: "📑" },
  { type: "note", label: "Note", icon: "📝" },
  { type: "image", label: "Image", icon: "🖼" },
  { type: "group", label: "Group", icon: "📁" },
];

/* ------------------------------------------------------------------ */
/* Component                                                         */
/* ------------------------------------------------------------------ */

export function Whiteboard() {
  const {
    board,
    addBoardNode,
    updateBoardNode,
    deleteBoardNode,
    addBoardEdge,
    deleteBoardEdge,
    plotBeats,
  } = useProjectStore();

  const nodes = useMemo(() => board?.nodes ?? [], [board]);
  const edges = useMemo(() => board?.edges ?? [], [board]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  // Beats not already placed on the board (by beatId).
  const availableBeats = useMemo(
    () => plotBeats.filter((b) => !nodes.some((n) => n.data.beatId === b.id)),
    [plotBeats, nodes],
  );

  const reactFlowNodes = useMemo(
    () =>
      nodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data as NodeData,
        draggable: true,
        selectable: true,
      })),
    [nodes],
  );

  const reactFlowEdges = useMemo(
    () =>
      edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        type: e.type === "custom" ? "smoothstep" : "bezier",
        label: e.label,
        animated: e.type === "causes",
      })) as Edge[],
    [edges],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const next = applyNodeChanges(changes, reactFlowNodes);
      // Persist position changes back to the store.
      for (const change of changes) {
        if (change.type === "position" && change.position && change.dragging === false) {
          const node = nodes.find((n) => n.id === change.id);
          if (node) {
            void updateBoardNode({ ...node, position: change.position });
          }
        }
      }
      void next;
    },
    [reactFlowNodes, nodes, updateBoardNode],
  );

  const onConnect = useCallback(
    (params: Connection) => {
      if (!params.source || !params.target) return;
      const edge: FlowEdge = {
        id: createUlid(),
        source: params.source,
        target: params.target,
        type: "custom",
      };
      void addBoardEdge(edge);
    },
    [addBoardEdge],
  );

  const handleAddNode = useCallback(
    async (type: FlowNode["type"]) => {
      const node: FlowNode = {
        id: createUlid(),
        type,
        position: { x: 100 + Math.random() * 300, y: 100 + Math.random() * 300 },
        data: { title: "", body: "" },
      };
      await addBoardNode(node);
      setShowAdd(false);
      setEditingId(node.id);
    },
    [addBoardNode],
  );

  const handleDeleteNode = useCallback(
    async (id: string) => {
      await deleteBoardNode(id);
      setEditingId(null);
    },
    [deleteBoardNode],
  );

  // Import selected plot beats as note nodes on the board.
  const handleImportBeats = useCallback(
    async (beatIds: string[]) => {
      const created: FlowNode[] = [];
      beatIds.forEach((beatId, i) => {
        const beat = plotBeats.find((b) => b.id === beatId);
        if (!beat) return;
        const node: FlowNode = {
          id: createUlid(),
          type: "note",
          position: { x: 100 + (i % 3) * 260, y: 100 + Math.floor(i / 3) * 200 },
          data: { title: beat.title, body: beat.body, beatId },
        };
        created.push(node);
      });
      // Add sequentially so each is persisted.
      for (const node of created) {
        await addBoardNode(node);
      }
      setShowImport(false);
    },
    [plotBeats, nodes, addBoardNode],
  );

  const onEdgesDelete = useCallback(
    (edges: Edge[]) => {
      for (const edge of edges) {
        void deleteBoardEdge(edge.id);
      }
    },
    [deleteBoardEdge],
  );

  return (
    <div className="wf">
      <div className="wf__header">
        <div>
          <h1 className="heading">Whiteboard</h1>
          <p className="muted">
            {nodes.length} node{nodes.length === 1 ? "" : "s"} · {edges.length} edge
            {edges.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="wf__actions">
          <Button variant="ghost" size="sm" onClick={() => setShowAdd((s) => !s)}>
            + Add node
          </Button>
          <Button
            variant="accent"
            size="sm"
            onClick={() => setShowImport(true)}
            disabled={availableBeats.length === 0}
          >
            + Add beats
          </Button>
        </div>
      </div>

      {showAdd && (
        <div className="wf__add">
          {ADDABLE.map((item) => (
            <button
              key={item.type}
              className="wf__add-item"
              onClick={() => handleAddNode(item.type)}
            >
              <span className="wf__add-icon">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}

      <div className="wf__canvas">
        <ReactFlow
          nodes={reactFlowNodes}
          edges={reactFlowEdges}
          onNodesChange={onNodesChange}
          onConnect={onConnect}
          onEdgesDelete={onEdgesDelete}
          nodeTypes={NODE_TYPES}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls />
          <div className="wf__edge-legend">
            <span title="Causes (animated)">— causes —</span>
            <span title="Leads to / contrasts">— leads to —</span>
          </div>
        </ReactFlow>
      </div>

      {editingId && (
        <EditNode
          node={nodes.find((n) => n.id === editingId)}
          onClose={() => setEditingId(null)}
          onDelete={() => handleDeleteNode(editingId)}
        />
      )}

      {showImport && (
        <ImportBeats
          beats={availableBeats}
          onClose={() => setShowImport(false)}
          onImport={(beatIds) => handleImportBeats(beatIds)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Edit node modal                                                   */
/* ------------------------------------------------------------------ */

interface EditNodeProps {
  node: FlowNode | undefined;
  onClose: () => void;
  onDelete: () => Promise<void>;
}

function EditNode({ node, onClose, onDelete }: EditNodeProps) {
  const { updateBoardNode, entities, chapters } = useProjectStore();
  const [title, setTitle] = useState<string>(String(node?.data.title ?? ""));
  const [body, setBody] = useState<string>(String(node?.data.body ?? ""));
  const [entityId, setEntityId] = useState<string | undefined>(
    node?.data.entityId as string | undefined,
  );
  const [chapterId, setChapterId] = useState<string | undefined>(
    node?.data.chapterId as string | undefined,
  );

  if (!node) return null;

  // Which cross-link selector applies to this node type?
  const showEntityLink = node.type === "character" || node.type === "world";
  const showChapterLink = node.type === "chapter";

  const linkedLabel =
    showEntityLink
      ? entityLabel(entities.find((e) => e.id === entityId)!)
      : showChapterLink
        ? chapters.find((c) => c.id === chapterId)?.title
        : undefined;

  const save = async () => {
    const data: Record<string, unknown> = { ...node.data, title, body };
    if (showEntityLink) {
      if (entityId) data.entityId = entityId;
      else delete data.entityId;
    }
    if (showChapterLink) {
      if (chapterId) data.chapterId = chapterId;
      else delete data.chapterId;
    }
    await updateBoardNode({ ...node, data });
    onClose();
  };

  return (
    <div className="wf__modal-overlay" onClick={onClose}>
      <div className="wf__modal" onClick={(e) => e.stopPropagation()}>
        <div className="wf__modal-head">
          <span className="wf__modal-type">{node.type}</span>
          <button className="wf__modal-close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="wf__modal-body">
          <label className="wf__field">
            <span>Title</span>
            <input
              className="wf__input"
              placeholder="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {(showEntityLink || showChapterLink) && (
            <label className="wf__field">
              <span>Linked {showEntityLink ? "entity" : "chapter"}</span>
              <select
                className="wf__input wf__select"
                value={showEntityLink ? entityId : chapterId ?? ""}
                onChange={(e) =>
                  showEntityLink
                    ? setEntityId(e.target.value || undefined)
                    : setChapterId(e.target.value || undefined)
                }
              >
                <option value="">— none —</option>
                {showEntityLink
                  ? entities.map((e) => (
                      <option key={e.id} value={e.id}>
                        {entityLabel(e)}
                      </option>
                    ))
                  : chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
              </select>
            </label>
          )}
          {linkedLabel && (
            <div className="wf__badge-row">
              <span className="ps-badge ps-badge-accent">linked: {linkedLabel}</span>
            </div>
          )}
          <textarea
            className="wf__textarea"
            placeholder="Notes"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        <div className="wf__modal-foot">
          <Button variant="danger" size="sm" onClick={onDelete}>
            Delete
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="accent" size="sm" onClick={save}>
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Import beats modal                                                  */
/* ------------------------------------------------------------------ */

interface ImportBeatsProps {
  beats: PlotBeat[];
  onClose: () => void;
  onImport: (beatIds: string[]) => void;
}

function ImportBeats({ beats, onClose, onImport }: ImportBeatsProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(beats.map((b) => b.id)));
  const clearAll = () => setSelected(new Set());

  return (
    <div className="wf__modal-overlay" onClick={onClose}>
      <div className="wf__modal wf__modal--wide" onClick={(e) => e.stopPropagation()}>
        <div className="wf__modal-head">
          <span className="wf__modal-type">Add beats to board</span>
          <button className="wf__modal-close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="wf__modal-body">
          {beats.length === 0 && <p className="muted">All beats are already on the board.</p>}
          <div className="wf__beat-list">
            {beats.map((b) => (
              <label key={b.id} className="wf__beat-item">
                <input
                  type="checkbox"
                  checked={selected.has(b.id)}
                  onChange={() => toggle(b.id)}
                />
                <span className="wf__beat-title">{b.title}</span>
                <span className="ps-badge ps-badge-neutral">{b.type}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="wf__modal-foot">
          <div className="wf__beat-actions">
            <button className="wf__link" onClick={selectAll}>
              Select all
            </button>
            <button className="wf__link" onClick={clearAll}>
              Clear
            </button>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="accent" size="sm" onClick={() => onImport([...selected])} disabled={selected.size === 0}>
            Add {selected.size} beat{selected.size === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </div>
  );
}
