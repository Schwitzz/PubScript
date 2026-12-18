/**
 * Zen Story Whiteboard (v0.4.0)
 *
 * Full-bleed spatial canvas built on React Flow v11:
 * - 8 bidirectional connection ports per node (ConnectionMode.Loose)
 * - 6 shapes (card, sticky, pill, ellipse, diamond, frame)
 * - Curated zen color palette + custom color
 * - Drag-to-resize (NodeResizer) + S/M/L size presets
 * - Double-click inline text editing on canvas
 * - Right-click any node or edge to open the Side Inspector
 * - Floating contextual toolbar on node selection & minimal bottom dock
 */
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  ConnectionMode,
  Handle,
  NodeResizer,
  NodeToolbar,
  Position,
  useReactFlow,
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
import type { FlowNode, FlowEdge, Entity } from "@pubscript/core";
import { Button, Select } from "@pubscript/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useProjectStore } from "../store/project-store.js";
import { SurfaceSuggestionsTray } from "../components/SurfaceSuggestionsTray.js";

/* ------------------------------------------------------------------ */
/* Types, Shapes, Colors & Sizes                                      */
/* ------------------------------------------------------------------ */

type NodeShape = "card" | "sticky" | "pill" | "ellipse" | "diamond" | "frame";

interface NodeData {
  title?: string;
  text?: string;
  body?: string;
  shape?: NodeShape;
  color?: string;
  width?: number;
  height?: number;
  entityId?: string;
  chapterId?: string;
  beatId?: string;
  // Runtime callbacks injected when building ReactFlow nodes
  onInlineSave?: (id: string, patch: { title: string; body: string }) => void;
  onPatchData?: (id: string, patch: Partial<NodeData>) => void;
  onOpenInspector?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
  [key: string]: unknown;
}

const SHAPES: Array<{ id: NodeShape; label: string; defaultW: number; defaultH: number }> = [
  { id: "card", label: "Card", defaultW: 220, defaultH: 112 },
  { id: "sticky", label: "Sticky", defaultW: 190, defaultH: 150 },
  { id: "pill", label: "Pill", defaultW: 190, defaultH: 64 },
  { id: "ellipse", label: "Ellipse", defaultW: 190, defaultH: 120 },
  { id: "diamond", label: "Diamond", defaultW: 190, defaultH: 140 },
  { id: "frame", label: "Frame", defaultW: 360, defaultH: 240 },
];

const ZEN_COLORS: Array<{ id: string; label: string; hex: string }> = [
  { id: "default", label: "Default", hex: "" },
  { id: "indigo", label: "Indigo", hex: "#7c8bf5" },
  { id: "sage", label: "Sage", hex: "#52c48c" },
  { id: "amber", label: "Amber", hex: "#d99b4e" },
  { id: "rose", label: "Rose", hex: "#e56b7d" },
  { id: "violet", label: "Violet", hex: "#9d7bff" },
  { id: "teal", label: "Teal", hex: "#4db6ac" },
  { id: "slate", label: "Slate", hex: "#78859b" },
];

const SIZE_PRESETS = {
  S: { width: 168, height: 84 },
  M: { width: 224, height: 120 },
  L: { width: 320, height: 184 },
} as const;

const EIGHT_PORTS: Array<{
  id: string;
  position: Position;
  style?: CSSProperties;
}> = [
  { id: "t", position: Position.Top, style: { left: "50%" } },
  { id: "tr", position: Position.Top, style: { left: "82%" } },
  { id: "r", position: Position.Right, style: { top: "50%" } },
  { id: "br", position: Position.Bottom, style: { left: "82%" } },
  { id: "b", position: Position.Bottom, style: { left: "50%" } },
  { id: "bl", position: Position.Bottom, style: { left: "18%" } },
  { id: "l", position: Position.Left, style: { top: "50%" } },
  { id: "tl", position: Position.Top, style: { left: "18%" } },
];

function inferDefaultShape(type: string | undefined): NodeShape {
  if (type === "group") return "frame";
  return "card";
}

function defaultSizeForShape(shape: NodeShape): { width: number; height: number } {
  const found = SHAPES.find((s) => s.id === shape);
  return found ? { width: found.defaultW, height: found.defaultH } : { width: 220, height: 112 };
}

function entityLabel(e: Entity | undefined): string {
  if (!e) return "";
  if ("name" in e) return e.name || "Untitled";
  return (e.body || "Untitled note").slice(0, 40);
}

/* ------------------------------------------------------------------ */
/* Zen Node Component (8 Ports, 6 Shapes, Resizable, Inline Edit)     */
/* ------------------------------------------------------------------ */

function ZenBoardNode({ id, data, type, selected }: NodeProps<NodeData>) {
  const shape: NodeShape = data.shape ?? inferDefaultShape(type);
  const color = data.color || "";
  const linked = Boolean(data.entityId || data.chapterId || data.beatId);
  const displayTitle = data.title || data.text || "Untitled";
  const displayBody = data.body || "";

  const [inlineEditing, setInlineEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(displayTitle);
  const [bodyDraft, setBodyDraft] = useState(displayBody);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!inlineEditing) {
      setTitleDraft(data.title || data.text || "");
      setBodyDraft(data.body || "");
    }
  }, [data.title, data.text, data.body, inlineEditing]);

  useEffect(() => {
    if (inlineEditing) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [inlineEditing]);

  const commitInline = useCallback(() => {
    setInlineEditing(false);
    const nextTitle = titleDraft.trim();
    const nextBody = bodyDraft;
    if (nextTitle !== (data.title || data.text || "") || nextBody !== (data.body || "")) {
      data.onInlineSave?.(id, { title: nextTitle, body: nextBody });
    }
  }, [id, titleDraft, bodyDraft, data]);

  const colorStyle: CSSProperties = color
    ? ({
        "--wf-fill": `color-mix(in srgb, ${color} ${shape === "sticky" ? "20%" : "13%"}, var(--ps-surface))`,
        "--wf-stroke": `color-mix(in srgb, ${color} 58%, var(--ps-border))`,
        "--wf-stroke-active": color,
      } as CSSProperties)
    : {};

  const diamondFill = color
    ? `color-mix(in srgb, ${color} 15%, var(--ps-surface))`
    : "var(--ps-surface)";
  const diamondStroke = selected
    ? color || "var(--ps-accent)"
    : color
      ? `color-mix(in srgb, ${color} 60%, var(--ps-border))`
      : "var(--ps-border)";

  return (
    <div
      className={`wf-node-wrap${selected ? " is-selected" : ""}`}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setInlineEditing(true);
      }}
    >
      <NodeResizer
        isVisible={Boolean(selected && !inlineEditing)}
        minWidth={shape === "pill" ? 120 : 110}
        minHeight={shape === "pill" ? 46 : 56}
        onResizeEnd={(_evt, params) => {
          data.onPatchData?.(id, {
            width: Math.round(params.width),
            height: Math.round(params.height),
          });
        }}
      />

      <NodeToolbar isVisible={Boolean(selected && !inlineEditing)} position={Position.Top} offset={10}>
        <div className="wf-toolbar nodrag">
          {SHAPES.map((sh) => (
            <button
              key={sh.id}
              type="button"
              className={`wf-toolbar__btn${shape === sh.id ? " is-active" : ""}`}
              title={`Shape: ${sh.label}`}
              onClick={() => data.onPatchData?.(id, { shape: sh.id })}
            >
              {sh.label}
            </button>
          ))}
          <span className="wf-toolbar__sep" />
          {ZEN_COLORS.slice(0, 6).map((c) => (
            <button
              key={c.id}
              type="button"
              className={`wf-toolbar__dot${color === c.hex ? " is-active" : ""}`}
              title={c.label}
              style={{ background: c.hex || "var(--ps-surface-2)" }}
              onClick={() => data.onPatchData?.(id, { color: c.hex })}
            />
          ))}
          <span className="wf-toolbar__sep" />
          {(["S", "M", "L"] as const).map((sz) => (
            <button
              key={sz}
              type="button"
              className="wf-toolbar__btn"
              title={`Resize to ${sz}`}
              onClick={() => data.onPatchData?.(id, SIZE_PRESETS[sz])}
            >
              {sz}
            </button>
          ))}
          <span className="wf-toolbar__sep" />
          <button
            type="button"
            className="wf-toolbar__btn"
            title="Inspect (or right-click)"
            onClick={() => data.onOpenInspector?.(id)}
          >
            Inspect
          </button>
          <button
            type="button"
            className="wf-toolbar__btn wf-toolbar__btn--danger"
            title="Delete node"
            onClick={() => data.onDelete?.(id)}
          >
            ×
          </button>
        </div>
      </NodeToolbar>

      {/* 8 Bidirectional Connection Handles */}
      {EIGHT_PORTS.map((p) => (
        <Handle
          key={p.id}
          id={p.id}
          type="source"
          position={p.position}
          className="wf-handle"
          style={p.style}
        />
      ))}

      <div
        className={`wf-node wf-node--shape-${shape}${selected ? " is-selected" : ""}`}
        style={colorStyle}
      >
        {shape === "diamond" && (
          <svg
            className="wf-node__diamond-bg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon
              points="50,2 98,50 50,98 2,50"
              fill={diamondFill}
              stroke={diamondStroke}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}

        {shape !== "pill" && (
          <div className="wf-node__meta">
            <span>{type === "group" ? "frame" : type}</span>
            {linked && <span className="wf-node__link-dot" title="Linked to manuscript item" />}
          </div>
        )}

        {inlineEditing ? (
          <div
            className="nodrag nowheel"
            style={{ display: "flex", flexDirection: "column", flex: 1, width: "100%" }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as HTMLElement | null)) {
                commitInline();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                commitInline();
              }
            }}
          >
            <input
              ref={titleInputRef}
              type="text"
              className="wf-node__inline-title"
              value={titleDraft}
              placeholder="Card title…"
              onChange={(e) => setTitleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitInline();
                }
              }}
            />
            {shape !== "pill" && (
              <textarea
                className="wf-node__inline-body"
                value={bodyDraft}
                placeholder="Notes…"
                onChange={(e) => setBodyDraft(e.target.value)}
              />
            )}
          </div>
        ) : (
          <>
            <div className="wf-node__title">{displayTitle}</div>
            {displayBody && shape !== "pill" && shape !== "diamond" && (
              <div className="wf-node__body">{displayBody}</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const NODE_TYPES = {
  character: ZenBoardNode,
  world: ZenBoardNode,
  chapter: ZenBoardNode,
  note: ZenBoardNode,
  image: ZenBoardNode,
  group: ZenBoardNode,
};

/* ------------------------------------------------------------------ */
/* Main Whiteboard Canvas                                             */
/* ------------------------------------------------------------------ */

function WhiteboardCanvas() {
  const {
    board,
    entities,
    chapters,
    plotBeats,
    saveBoard,
    addBoardNode,
    updateBoardNode,
    deleteBoardNode,
    addBoardEdge,
    deleteBoardEdge,
  } = useProjectStore();

  const { screenToFlowPosition, fitView } = useReactFlow();

  const nodes = useMemo(() => board?.nodes ?? [], [board]);
  const edges = useMemo(() => board?.edges ?? [], [board]);

  const [inspectedNodeId, setInspectedNodeId] = useState<string | null>(null);
  const [inspectedEdgeId, setInspectedEdgeId] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);

  const [rfNodes, setRfNodes] = useState<Node<NodeData>[]>([]);
  const [rfEdges, setRfEdges] = useState<Edge[]>([]);

  const handlePatchNodeData = useCallback(
    (id: string, patch: Partial<NodeData>) => {
      const storeNode = nodes.find((n) => n.id === id);
      if (!storeNode) return;
      void updateBoardNode({
        ...storeNode,
        data: { ...storeNode.data, ...patch },
      });
    },
    [nodes, updateBoardNode],
  );

  const handleInlineSave = useCallback(
    (id: string, patch: { title: string; body: string }) => {
      handlePatchNodeData(id, patch);
    },
    [handlePatchNodeData],
  );

  const handleOpenInspector = useCallback((id: string) => {
    setInspectedEdgeId(null);
    setInspectedNodeId(id);
  }, []);

  const handleDuplicateNode = useCallback(
    (id: string) => {
      const src = nodes.find((n) => n.id === id);
      if (!src) return;
      const copy: FlowNode = {
        id: createUlid(),
        type: src.type,
        position: { x: src.position.x + 32, y: src.position.y + 32 },
        data: { ...src.data },
      };
      void addBoardNode(copy);
    },
    [nodes, addBoardNode],
  );

  const handleDeleteNode = useCallback(
    (id: string) => {
      void deleteBoardNode(id);
      if (inspectedNodeId === id) setInspectedNodeId(null);
    },
    [deleteBoardNode, inspectedNodeId],
  );

  // Sync store nodes -> React Flow controlled state
  useEffect(() => {
    setRfNodes((prev) => {
      const prevMap = new Map(prev.map((p) => [p.id, p]));
      return nodes.map((n) => {
        const existing = prevMap.get(n.id);
        const data = n.data as NodeData;
        const shape = data.shape ?? inferDefaultShape(n.type);
        const defaults = defaultSizeForShape(shape);
        const width = typeof data.width === "number" ? data.width : defaults.width;
        const height = typeof data.height === "number" ? data.height : defaults.height;
        return {
          id: n.id,
          type: n.type,
          position: n.position,
          style: {
            width,
            height,
            zIndex: shape === "frame" ? 0 : 2,
          },
          data: {
            ...data,
            onInlineSave: handleInlineSave,
            onPatchData: handlePatchNodeData,
            onOpenInspector: handleOpenInspector,
            onDuplicate: handleDuplicateNode,
            onDelete: handleDeleteNode,
          },
          draggable: true,
          selectable: true,
          selected: existing?.selected ?? false,
        };
      });
    });
  }, [
    nodes,
    handleInlineSave,
    handlePatchNodeData,
    handleOpenInspector,
    handleDuplicateNode,
    handleDeleteNode,
  ]);

  // Sync store edges -> React Flow controlled state
  useEffect(() => {
    setRfEdges((prev) => {
      const prevMap = new Map(prev.map((p) => [p.id, p]));
      return edges.map((e) => {
        const existing = prevMap.get(e.id);
        const dash =
          e.lineStyle === "dashed"
            ? "6 4"
            : e.lineStyle === "dotted"
              ? "2 4"
              : undefined;
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}),
          ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}),
          type: e.type === "custom" ? "smoothstep" : "default",
          label: e.label ?? (e.type !== "custom" ? e.type : undefined),
          animated: e.type === "causes",
          selectable: true,
          focusable: true,
          selected: existing?.selected ?? false,
          style: {
            strokeWidth: 2,
            cursor: "pointer",
            ...(e.color ? { stroke: e.color } : {}),
            ...(dash ? { strokeDasharray: dash } : {}),
          },
        };
      });
    });
  }, [edges]);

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
        ...(params.sourceHandle ? { sourceHandle: params.sourceHandle } : {}),
        ...(params.targetHandle ? { targetHandle: params.targetHandle } : {}),
        type: "leads-to",
        label: "",
      };
      void addBoardEdge(edge);
    },
    [addBoardEdge],
  );

  const createNodeAt = useCallback(
    async (
      type: FlowNode["type"],
      shape: NodeShape,
      pos?: { x: number; y: number },
      extra?: Partial<NodeData>,
    ) => {
      const defaults = defaultSizeForShape(shape);
      const offset = nodes.length * 26;
      const node: FlowNode = {
        id: createUlid(),
        type,
        position: pos ?? {
          x: 160 + (offset % 320),
          y: 120 + Math.floor(offset / 320) * 140,
        },
        data: {
          title: shape === "frame" ? "Act / Group" : "New Card",
          body: "",
          shape,
          width: defaults.width,
          height: defaults.height,
          ...(shape === "sticky" ? { color: "#d99b4e" } : {}),
          ...extra,
        },
      };
      await addBoardNode(node);
    },
    [addBoardNode, nodes.length],
  );

  const availableBeats = useMemo(
    () => plotBeats.filter((b) => !nodes.some((n) => n.data.beatId === b.id)),
    [plotBeats, nodes],
  );

  const handleImportBeats = useCallback(
    async (beatIds: string[]) => {
      if (!board) return;
      const created: FlowNode[] = [];
      beatIds.forEach((beatId, i) => {
        const beat = plotBeats.find((b) => b.id === beatId);
        if (!beat) return;
        created.push({
          id: createUlid(),
          type: "note",
          position: { x: 100 + (i % 3) * 260, y: 100 + Math.floor(i / 3) * 180 },
          data: {
            title: beat.title,
            body: beat.body,
            beatId,
            shape: "card",
            width: 224,
            height: 120,
          },
        });
      });
      await saveBoard({ ...board, nodes: [...board.nodes, ...created] });
      setShowImport(false);
    },
    [board, plotBeats, saveBoard],
  );

  const inspectedNode = useMemo(
    () => nodes.find((n) => n.id === inspectedNodeId) ?? null,
    [nodes, inspectedNodeId],
  );

  const inspectedEdge = useMemo(
    () => edges.find((e) => e.id === inspectedEdgeId) ?? null,
    [edges, inspectedEdgeId],
  );

  const handleUpdateEdge = useCallback(
    (id: string, patch: Partial<FlowEdge>) => {
      if (!board) return;
      const nextEdges = board.edges.map((e) => (e.id === id ? { ...e, ...patch } : e));
      void saveBoard({ ...board, edges: nextEdges });
    },
    [board, saveBoard],
  );

  const handleDeleteEdge = useCallback(
    (id: string) => {
      void deleteBoardEdge(id);
      if (inspectedEdgeId === id) setInspectedEdgeId(null);
    },
    [deleteBoardEdge, inspectedEdgeId],
  );

  return (
    <div className="wf">
      <SurfaceSuggestionsTray surface="whiteboard" />

      <div
        className="wf__canvas"
        onDoubleClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest(".react-flow__node") || target.closest(".wf__dock") || target.closest(".wf-inspector")) {
            return;
          }
          const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
          void createNodeAt("note", "card", { x: pos.x - 110, y: pos.y - 56 });
        }}
      >
        <div className="wf__status-pill">
          <span className="wf__status-title">Whiteboard</span>
          <span className="wf__status-meta">
            {nodes.length} card{nodes.length === 1 ? "" : "s"} · {edges.length} link
            {edges.length === 1 ? "" : "s"} · Double-click to write · Right-click to inspect
          </span>
        </div>

        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={NODE_TYPES}
          connectionMode={ConnectionMode.Loose}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeContextMenu={(e, node) => {
            e.preventDefault();
            setInspectedEdgeId(null);
            setInspectedNodeId(node.id);
          }}
          onEdgeContextMenu={(e, edge) => {
            e.preventDefault();
            setInspectedNodeId(null);
            setInspectedEdgeId(edge.id);
          }}
          onPaneClick={() => {
            setInspectedNodeId(null);
            setInspectedEdgeId(null);
          }}
          deleteKeyCode={["Backspace", "Delete"]}
          fitView
          snapToGrid
          snapGrid={[16, 16]}
          minZoom={0.25}
          maxZoom={2}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
          <Controls showInteractive={false} />
        </ReactFlow>

        {/* Minimal Floating Bottom Dock */}
        <div className="wf__dock" role="toolbar" aria-label="Whiteboard actions">
          <button
            type="button"
            className="wf__dock-btn"
            onClick={() => void createNodeAt("note", "card")}
          >
            + Card
          </button>
          <button
            type="button"
            className="wf__dock-btn"
            onClick={() => void createNodeAt("note", "sticky")}
          >
            + Sticky
          </button>
          <button
            type="button"
            className="wf__dock-btn"
            onClick={() => void createNodeAt("note", "diamond")}
          >
            + Turn
          </button>
          <button
            type="button"
            className="wf__dock-btn"
            onClick={() => void createNodeAt("group", "frame")}
          >
            + Frame
          </button>
          <span className="wf__dock-divider" />
          {availableBeats.length > 0 && (
            <button
              type="button"
              className="wf__dock-btn"
              onClick={() => setShowImport(true)}
            >
              Import Beats
            </button>
          )}
          <button
            type="button"
            className="wf__dock-btn"
            onClick={() => fitView({ padding: 0.2, duration: 300 })}
          >
            Fit View
          </button>
        </div>

        {/* Right-Click Side Inspector: Node */}
        {inspectedNode && (
          <NodeSideInspector
            node={inspectedNode}
            entities={entities}
            chapters={chapters}
            onPatch={(patch) => {
              const { type: nextType, ...dataPatch } = patch;
              void updateBoardNode({
                ...inspectedNode,
                ...(nextType ? { type: nextType } : {}),
                data: { ...inspectedNode.data, ...dataPatch },
              });
            }}
            onDuplicate={() => handleDuplicateNode(inspectedNode.id)}
            onDelete={() => handleDeleteNode(inspectedNode.id)}
            onClose={() => setInspectedNodeId(null)}
          />
        )}

        {/* Right-Click Side Inspector: Edge */}
        {inspectedEdge && (
          <EdgeSideInspector
            edge={inspectedEdge}
            onUpdate={(patch) => handleUpdateEdge(inspectedEdge.id, patch)}
            onDelete={() => handleDeleteEdge(inspectedEdge.id)}
            onClose={() => setInspectedEdgeId(null)}
          />
        )}
      </div>

      {showImport && (
        <ImportBeatsModal
          beats={availableBeats}
          onImport={(ids) => void handleImportBeats(ids)}
          onClose={() => setShowImport(false)}
        />
      )}
    </div>
  );
}

export function Whiteboard() {
  return (
    <ReactFlowProvider>
      <WhiteboardCanvas />
    </ReactFlowProvider>
  );
}

/* ------------------------------------------------------------------ */
/* Right-Click Side Inspector: Node                                   */
/* ------------------------------------------------------------------ */

function NodeSideInspector({
  node,
  entities,
  chapters,
  onPatch,
  onDuplicate,
  onDelete,
  onClose,
}: {
  node: FlowNode;
  entities: Entity[];
  chapters: Array<{ id: string; title: string }>;
  onPatch: (patch: Partial<NodeData> & { type?: FlowNode["type"] }) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const data = node.data as NodeData;
  const shape = data.shape ?? inferDefaultShape(node.type);
  const color = data.color || "";
  const defaults = defaultSizeForShape(shape);
  const width = typeof data.width === "number" ? data.width : defaults.width;
  const height = typeof data.height === "number" ? data.height : defaults.height;

  return (
    <aside className="wf-inspector" aria-label="Card Inspector">
      <div className="wf-inspector__header">
        <h3 className="wf-inspector__title">Inspect Card</h3>
        <button type="button" className="wf-inspector__close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>

      <div className="wf-inspector__body">
        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Title</span>
          <input
            type="text"
            className="ps-zen-input"
            value={data.title || data.text || ""}
            onChange={(e) => onPatch({ title: e.target.value })}
            placeholder="Card title…"
          />
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Notes</span>
          <textarea
            className="ps-zen-textarea"
            style={{ minHeight: 80 }}
            value={data.body || ""}
            onChange={(e) => onPatch({ body: e.target.value })}
            placeholder="Scene notes, motivations, clues…"
          />
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Shape</span>
          <div className="wf-inspector__shapes">
            {SHAPES.map((sh) => (
              <button
                key={sh.id}
                type="button"
                className={`wf-inspector__shape-btn${shape === sh.id ? " is-active" : ""}`}
                onClick={() => onPatch({ shape: sh.id })}
              >
                {sh.label}
              </button>
            ))}
          </div>
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Color</span>
          <div className="wf-inspector__colors">
            {ZEN_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                className={`ps-zen-swatch${color === c.hex ? " is-active" : ""}`}
                style={{ background: c.hex || "var(--ps-surface-2)" }}
                onClick={() => onPatch({ color: c.hex })}
              />
            ))}
            <label className="ps-zen-color-picker" title="Custom color">
              <span>+</span>
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : "#7c8bf5"}
                onChange={(e) => onPatch({ color: e.target.value })}
              />
            </label>
          </div>
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">{`Size (${width} × ${height})`}</span>
          <div style={{ display: "flex", gap: 6 }}>
            {(["S", "M", "L"] as const).map((sz) => (
              <Button
                key={sz}
                variant="secondary"
                size="sm"
                onClick={() => onPatch(SIZE_PRESETS[sz])}
              >
                {sz}
              </Button>
            ))}
          </div>
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Category</span>
          <Select
            value={node.type}
            onChange={(e) => onPatch({ type: e.target.value as FlowNode["type"] })}
            options={[
              { value: "note", label: "Note" },
              { value: "character", label: "Character" },
              { value: "world", label: "World" },
              { value: "chapter", label: "Chapter" },
              { value: "group", label: "Frame / Group" },
            ]}
          />
        </div>

        {entities.length > 0 && (
          <div className="wf-inspector__group">
            <span className="wf-inspector__label">Link Entity</span>
            <Select
              value={data.entityId ?? ""}
              onChange={(e) => {
                const entityId = e.target.value;
                const ent = entities.find((x) => x.id === entityId);
                onPatch({
                  entityId: entityId || "",
                  ...(ent && !data.title ? { title: entityLabel(ent) } : {}),
                });
              }}
              options={[
                { value: "", label: "None" },
                ...entities.map((e) => ({ value: e.id, label: entityLabel(e) })),
              ]}
            />
          </div>
        )}

        {chapters.length > 0 && (
          <div className="wf-inspector__group">
            <span className="wf-inspector__label">Link Chapter</span>
            <Select
              value={data.chapterId ?? ""}
              onChange={(e) => {
                const chapterId = e.target.value;
                const ch = chapters.find((x) => x.id === chapterId);
                onPatch({
                  chapterId: chapterId || "",
                  ...(ch && !data.title ? { title: ch.title } : {}),
                });
              }}
              options={[
                { value: "", label: "None" },
                ...chapters.map((c) => ({ value: c.id, label: c.title })),
              ]}
            />
          </div>
        )}
      </div>

      <div className="wf-inspector__footer">
        <Button variant="secondary" size="sm" onClick={onDuplicate}>
          Duplicate
        </Button>
        <Button variant="danger" size="sm" onClick={onDelete}>
          Delete
        </Button>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Right-Click Side Inspector: Edge                                   */
/* ------------------------------------------------------------------ */

function EdgeSideInspector({
  edge,
  onUpdate,
  onDelete,
  onClose,
}: {
  edge: FlowEdge;
  onUpdate: (patch: Partial<FlowEdge>) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <aside className="wf-inspector" aria-label="Connection Inspector">
      <div className="wf-inspector__header">
        <h3 className="wf-inspector__title">Inspect Connection</h3>
        <button type="button" className="wf-inspector__close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>

      <div className="wf-inspector__body">
        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Label</span>
          <input
            type="text"
            className="ps-zen-input"
            value={edge.label ?? ""}
            onChange={(e) => onUpdate({ label: e.target.value })}
            placeholder="e.g. betrays, leads to, echoes…"
          />
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Relationship</span>
          <Select
            value={edge.type}
            onChange={(e) => onUpdate({ type: e.target.value as FlowEdge["type"] })}
            options={[
              { value: "leads-to", label: "Leads to" },
              { value: "causes", label: "Causes (animated)" },
              { value: "contrasts", label: "Contrasts" },
              { value: "custom", label: "Stepped / Custom" },
            ]}
          />
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Line Style</span>
          <Select
            value={edge.lineStyle ?? "solid"}
            onChange={(e) =>
              onUpdate({ lineStyle: e.target.value as "solid" | "dashed" | "dotted" })
            }
            options={[
              { value: "solid", label: "Solid" },
              { value: "dashed", label: "Dashed" },
              { value: "dotted", label: "Dotted" },
            ]}
          />
        </div>

        <div className="wf-inspector__group">
          <span className="wf-inspector__label">Color</span>
          <div className="wf-inspector__colors">
            {ZEN_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                className={`ps-zen-swatch${(edge.color ?? "") === c.hex ? " is-active" : ""}`}
                style={{ background: c.hex || "var(--ps-text-muted)" }}
                onClick={() => onUpdate({ color: c.hex })}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="wf-inspector__footer">
        <span />
        <Button variant="danger" size="sm" onClick={onDelete}>
          Delete Line
        </Button>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Import Plot Beats Modal                                            */
/* ------------------------------------------------------------------ */

function ImportBeatsModal({
  beats,
  onImport,
  onClose,
}: {
  beats: Array<{ id: string; title: string; body: string }>;
  onImport: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<string[]>(beats.map((b) => b.id));

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="wf-modal-backdrop" onClick={onClose}>
      <div className="wf-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Import Plot Beats</h3>
          <button type="button" className="wf-inspector__close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="wf-modal__list">
          {beats.map((b) => (
            <label key={b.id} className="wf-modal__item">
              <input
                type="checkbox"
                checked={selected.includes(b.id)}
                onChange={() => toggle(b.id)}
              />
              <div>
                <div style={{ fontWeight: 600 }}>{b.title}</div>
                {b.body && (
                  <div style={{ fontSize: 12, color: "var(--ps-text-muted)" }}>
                    {b.body.slice(0, 90)}
                  </div>
                )}
              </div>
            </label>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={selected.length === 0}
            onClick={() => onImport(selected)}
          >
            {`Import ${selected.length} Beat${selected.length === 1 ? "" : "s"}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
