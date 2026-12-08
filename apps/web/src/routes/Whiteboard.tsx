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
  type Node,
  type Edge,
  type Connection,
  type NodeChange,
  type EdgeChange,
  applyNodeChanges,
  applyEdgeChanges,
} from "reactflow";
import "reactflow/dist/base.css";
import "reactflow/dist/style.css";

import { createUlid } from "@pubscript/core";
import type { FlowNode, FlowEdge, Entity, PlotBeat } from "@pubscript/core";
import { Button } from "@pubscript/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useProjectStore } from "../store/project-store.js";
import { SurfaceSuggestionsTray } from "../components/SurfaceSuggestionsTray.js";

/* ------------------------------------------------------------------ */
/* Custom node views                                                 */
/* ------------------------------------------------------------------ */

interface NodeData {
  title?: string;
  text?: string;
  body?: string;
  role?: string;
  kind?: string;
  entityId?: string;
  chapterId?: string;
  beatId?: string;
  onEdit?: (id: string) => void;
  [key: string]: unknown;
}

/** A human-readable label for an entity, regardless of its kind. */
function entityLabel(e: Entity | undefined): string {
  if (!e) return "";
  if ("name" in e) return e.name || "Untitled";
  return (e.body || "Untitled note").slice(0, 40);
}

function BaseNode({ id, data, type, selected }: NodeProps<NodeData>) {
  const linked: string | undefined =
    (data.entityId as string | undefined) ||
    (data.chapterId as string | undefined) ||
    (data.beatId as string | undefined);
  const displayTitle = data.title || data.text || "Untitled";
  return (
    <div
      className={`wf-node wf-node--${type}${linked ? " wf-node--linked" : ""}${selected ? " wf-node--selected" : ""}`}
    >
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <div className="wf-node__top">
        <div className="wf-node__type">{type}</div>
        {data.onEdit && (
          <button
            type="button"
            className="wf-node__edit-btn nodrag"
            title="Edit node"
            onClick={(e) => {
              e.stopPropagation();
              data.onEdit?.(id);
            }}
          >
            ✎
          </button>
        )}
      </div>
      <div className="wf-node__title">{displayTitle}</div>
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
    saveBoard,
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
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const openEditNode = useCallback((id: string) => {
    setEditingId(id);
  }, []);

  // Controlled ReactFlow state synced with the persisted board so dragging and
  // selection updates happen at 60fps in real time.
  const [rfNodes, setRfNodes] = useState<Node<NodeData>[]>([]);
  const [rfEdges, setRfEdges] = useState<Edge[]>([]);

  useEffect(() => {
    setRfNodes((prev) => {
      const prevMap = new Map(prev.map((p) => [p.id, p]));
      return nodes.map((n) => {
        const existing = prevMap.get(n.id);
        return {
          id: n.id,
          type: n.type,
          position: n.position,
          data: { ...(n.data as NodeData), onEdit: openEditNode },
          draggable: true,
          selectable: true,
          selected: existing?.selected ?? false,
        };
      });
    });
  }, [nodes, openEditNode]);

  useEffect(() => {
    setRfEdges((prev) => {
      const prevMap = new Map(prev.map((p) => [p.id, p]));
      return edges.map((e) => {
        const existing = prevMap.get(e.id);
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          type: e.type === "custom" ? "smoothstep" : "default",
          label: e.label ?? (e.type !== "custom" ? e.type : undefined),
          animated: e.type === "causes",
          selectable: true,
          focusable: true,
          selected: existing?.selected ?? false,
          style: { strokeWidth: 2, cursor: "pointer" },
        };
      });
    });
  }, [edges]);

  // Beats not already placed on the board (by beatId).
  const availableBeats = useMemo(
    () => plotBeats.filter((b) => !nodes.some((n) => n.data.beatId === b.id)),
    [plotBeats, nodes],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setRfNodes((current) => {
        const next = applyNodeChanges(changes, current);
        for (const change of changes) {
          if (change.type === "position" && change.dragging === false) {
            const movedRf = next.find((n) => n.id === change.id);
            const storeNode = nodes.find((n) => n.id === change.id);
            if (movedRf && storeNode) {
              void updateBoardNode({
                ...storeNode,
                position: movedRf.position,
              });
            }
          } else if (change.type === "remove") {
            void deleteBoardNode(change.id);
          }
        }
        return next;
      });
    },
    [nodes, updateBoardNode, deleteBoardNode],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      setRfEdges((current) => {
        const next = applyEdgeChanges(changes, current);
        for (const change of changes) {
          if (change.type === "remove") {
            void deleteBoardEdge(change.id);
          }
        }
        return next;
      });
    },
    [deleteBoardEdge],
  );

  const onConnect = useCallback(
    (params: Connection) => {
      if (!params.source || !params.target) return;
      const edge: FlowEdge = {
        id: createUlid(),
        source: params.source,
        target: params.target,
        type: "leads-to",
        label: "leads to",
      };
      void addBoardEdge(edge);
    },
    [addBoardEdge],
  );

  const handleAddNode = useCallback(
    async (type: FlowNode["type"]) => {
      const offset = nodes.length * 28;
      const node: FlowNode = {
        id: createUlid(),
        type,
        position: { x: 140 + (offset % 360), y: 120 + (Math.floor(offset / 360) * 160) },
        data: { title: "", body: "" },
      };
      await addBoardNode(node);
      setShowAdd(false);
      setEditingId(node.id);
    },
    [addBoardNode, nodes.length],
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
      if (!board) return;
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
      await saveBoard({ ...board, nodes: [...board.nodes, ...created] });
      setShowImport(false);
    },
    [board, plotBeats, saveBoard],
  );

  const onEdgesDelete = useCallback(
    (deletedEdges: Edge[]) => {
      for (const edge of deletedEdges) {
        void deleteBoardEdge(edge.id);
      }
    },
    [deleteBoardEdge],
  );

  const editingNode = useMemo(
    () => nodes.find((n) => n.id === editingId),
    [nodes, editingId],
  );

  const editingEdge = useMemo(
    () => edges.find((e) => e.id === editingEdgeId),
    [edges, editingEdgeId],
  );

  return (
    <div className="wf">
      <div className="wf__header">
        <div>
          <h1 className="heading">Whiteboard</h1>
          <p className="muted">
            {nodes.length} node{nodes.length === 1 ? "" : "s"} · {edges.length} connection
            {edges.length === 1 ? "" : "s"} · Click any node or line to edit or delete
          </p>
        </div>
        <div className="wf__actions">
          <Button variant="secondary" size="sm" onClick={() => setShowAdd((s) => !s)}>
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
              type="button"
              className="wf__add-item"
              onClick={() => void handleAddNode(item.type)}
            >
              <span className="wf__add-icon">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}

      <SurfaceSuggestionsTray surface="whiteboard" />
      <div className="wf__canvas">
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onEdgesDelete={onEdgesDelete}
          onNodeClick={(_event, node) => setEditingId(node.id)}
          onNodeDoubleClick={(_event, node) => setEditingId(node.id)}
          onEdgeClick={(_event, edge) => setEditingEdgeId(edge.id)}
          deleteKeyCode={["Backspace", "Delete"]}
          nodeTypes={NODE_TYPES}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls />
          <div className="wf__edge-legend">
            <span title="Causes (animated)">— causes —</span>
            <span title="Leads to / contrasts">— leads to —</span>
            <span>Click any node or line to edit/delete</span>
          </div>
        </ReactFlow>
      </div>

      {editingId && editingNode && (
        <EditNode
          key={editingNode.id}
          node={editingNode}
          onClose={() => setEditingId(null)}
          onDelete={() => handleDeleteNode(editingId)}
        />
      )}

      {editingEdgeId && editingEdge && (
        <EditEdgeModal
          key={editingEdge.id}
          edge={editingEdge}
          nodes={nodes}
          onClose={() => setEditingEdgeId(null)}
          onSave={async (updated) => {
            if (!board) return;
            await saveBoard({
              ...board,
              edges: board.edges.map((e) => (e.id === updated.id ? updated : e)),
            });
            setEditingEdgeId(null);
          }}
          onDelete={async () => {
            await deleteBoardEdge(editingEdge.id);
            setEditingEdgeId(null);
          }}
        />
      )}

      {showImport && (
        <ImportBeats
          beats={availableBeats}
          onClose={() => setShowImport(false)}
          onImport={(beatIds) => void handleImportBeats(beatIds)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Edit node modal                                                   */
/* ------------------------------------------------------------------ */

interface EditNodeProps {
  node: FlowNode;
  onClose: () => void;
  onDelete: () => Promise<void>;
}

function EditNode({ node, onClose, onDelete }: EditNodeProps) {
  const { updateBoardNode, entities, chapters } = useProjectStore();
  const initialTitle = String(node.data.title ?? node.data.text ?? "");
  const [title, setTitle] = useState<string>(initialTitle);
  const [body, setBody] = useState<string>(String(node.data.body ?? ""));
  const [entityId, setEntityId] = useState<string>(
    String(node.data.entityId ?? ""),
  );
  const [chapterId, setChapterId] = useState<string>(
    String(node.data.chapterId ?? ""),
  );

  const showEntityLink = node.type === "character" || node.type === "world";
  const showChapterLink = node.type === "chapter";

  const candidateEntities = useMemo(() => {
    if (node.type === "character") {
      const chars = entities.filter((e) => !("fields" in e) && !("body" in e));
      return chars.length > 0 ? chars : entities;
    }
    if (node.type === "world") {
      const worlds = entities.filter((e) => "fields" in e);
      return worlds.length > 0 ? worlds : entities;
    }
    return entities;
  }, [entities, node.type]);

  const matchedEntity = useMemo(
    () => (entityId ? entities.find((e) => e.id === entityId) : undefined),
    [entities, entityId],
  );

  const matchedChapter = useMemo(
    () => (chapterId ? chapters.find((c) => c.id === chapterId) : undefined),
    [chapters, chapterId],
  );

  const linkedLabel = showEntityLink
    ? matchedEntity
      ? entityLabel(matchedEntity)
      : undefined
    : showChapterLink
      ? matchedChapter?.title
      : undefined;

  const save = async () => {
    const resolvedTitle = title.trim() || linkedLabel || `Untitled ${node.type}`;
    const data: Record<string, unknown> = {
      ...node.data,
      title: resolvedTitle,
      text: resolvedTitle,
      body,
    };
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
          <span className="wf__modal-type">Edit {node.type} node</span>
          <button type="button" className="wf__modal-close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="wf__modal-body">
          <label className="wf__field">
            <span>Title</span>
            <input
              className="wf__input"
              placeholder={`Enter ${node.type} title…`}
              value={title}
              autoFocus
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void save();
                }
              }}
            />
          </label>
          {(showEntityLink || showChapterLink) && (
            <label className="wf__field">
              <span>Linked {showEntityLink ? node.type : "chapter"}</span>
              <select
                className="wf__input wf__select"
                value={showEntityLink ? entityId : chapterId}
                onChange={(e) => {
                  const val = e.target.value;
                  if (showEntityLink) {
                    setEntityId(val);
                    const ent = entities.find((x) => x.id === val);
                    if (ent && !title.trim()) {
                      setTitle(entityLabel(ent));
                    }
                  } else {
                    setChapterId(val);
                    const ch = chapters.find((x) => x.id === val);
                    if (ch && !title.trim()) {
                      setTitle(ch.title);
                    }
                  }
                }}
              >
                <option value="">— none —</option>
                {showEntityLink
                  ? candidateEntities.map((e) => (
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
          <label className="wf__field">
            <span>Description / Notes</span>
            <textarea
              className="wf__textarea"
              placeholder="Add notes or details…"
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
        </div>
        <div className="wf__modal-foot">
          <Button variant="danger" size="sm" onClick={() => void onDelete()}>
            Delete Node
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="accent" size="sm" onClick={() => void save()}>
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Edit / delete edge (connecting line) modal                          */
/* ------------------------------------------------------------------ */

interface EditEdgeModalProps {
  edge: FlowEdge;
  nodes: FlowNode[];
  onClose: () => void;
  onSave: (edge: FlowEdge) => Promise<void>;
  onDelete: () => Promise<void>;
}

function EditEdgeModal({ edge, nodes, onClose, onSave, onDelete }: EditEdgeModalProps) {
  const [type, setType] = useState<FlowEdge["type"]>(edge.type);
  const [label, setLabel] = useState<string>(edge.label ?? "");

  const sourceNode = nodes.find((n) => n.id === edge.source);
  const targetNode = nodes.find((n) => n.id === edge.target);
  const sourceTitle = String(sourceNode?.data.title ?? sourceNode?.data.text ?? "Source");
  const targetTitle = String(targetNode?.data.title ?? targetNode?.data.text ?? "Target");

  return (
    <div className="wf__modal-overlay" onClick={onClose}>
      <div className="wf__modal" onClick={(e) => e.stopPropagation()}>
        <div className="wf__modal-head">
          <span className="wf__modal-type">Connection Line</span>
          <button type="button" className="wf__modal-close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="wf__modal-body">
          <p className="muted" style={{ margin: 0 }}>
            <strong>{sourceTitle}</strong> → <strong>{targetTitle}</strong>
          </p>
          <label className="wf__field">
            <span>Connection Type</span>
            <select
              className="wf__input wf__select"
              value={type}
              onChange={(e) => setType(e.target.value as FlowEdge["type"])}
            >
              <option value="leads-to">Leads to</option>
              <option value="causes">Causes (animated)</option>
              <option value="contrasts">Contrasts</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          <label className="wf__field">
            <span>Label (optional)</span>
            <input
              className="wf__input"
              placeholder="e.g. triggers, opposes, follows…"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
        </div>
        <div className="wf__modal-foot">
          <Button variant="danger" size="sm" onClick={() => void onDelete()}>
            Delete Line
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="accent"
            size="sm"
            onClick={() =>
              void onSave({
                ...edge,
                type,
                ...(label.trim() ? { label: label.trim() } : {}),
              })
            }
          >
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
          <button type="button" className="wf__modal-close" onClick={onClose}>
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
            <button type="button" className="wf__link" onClick={selectAll}>
              Select all
            </button>
            <button type="button" className="wf__link" onClick={clearAll}>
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
