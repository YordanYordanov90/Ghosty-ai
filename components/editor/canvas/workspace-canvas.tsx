"use client";

import type { MouseEvent as ReactMouseEvent, Ref } from "react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import { Background, BackgroundVariant, ConnectionMode, MarkerType, ReactFlowProvider, ReactFlow, type NodeChange, type NodeProps, type OnConnect, type EdgeProps, useReactFlow } from "@xyflow/react";
import { useUpdateMyPresence } from "@liveblocks/react";
import { useLiveblocksFlow } from "@liveblocks/react-flow";
import { useCanRedo, useCanUndo, useRedo, useUndo } from "@liveblocks/react/suspense";

import type { CanvasEdge, CanvasNode, CanvasSnapshot } from "@/types/canvas";
import { DEFAULT_NODE_COLOR_PAIR } from "@/types/canvas";
import { CanvasShapeVisual } from "@/components/editor/canvas/canvas-shape-visual";
import { CanvasEdgeRenderer } from "@/components/editor/canvas/canvas-edge";
import type { CanvasTemplate } from "@/components/editor/starter-templates";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useCanvasEditing } from "@/hooks/use-canvas-editing";
import { useCanvasRecovery } from "@/hooks/use-canvas-recovery";
import { useCanvasAutosave } from "@/hooks/use-canvas-autosave";
import type { SaveStatus } from "@/hooks/use-canvas-autosave";



import "@xyflow/react/dist/style.css";
import "@liveblocks/react-ui/styles.css";
import "@liveblocks/react-flow/styles.css";
import Image from "next/image";

import { buildTemplateImportChanges } from "@/lib/canvas-template-import";
import { CanvasStatusBanners } from "@/components/editor/canvas/canvas-status-banners";
import { CanvasViewportControls } from "@/components/editor/canvas/canvas-viewport-controls";
import {
  CanvasGenerationOverlay,
  CanvasNodeRenderer,
  PresenceAvatarGroup,
  PresenceCursors,
  parseShapeDrop,
  SHAPE_DND_MIME,
  ShapeToolbar,
  type ShapePayload,
} from "./canvas-presentation";

export interface WorkspaceCanvasProps {
  roomId: string;
  onSaveStatusChange?: (status: SaveStatus) => void;
  onCanvasSnapshotChange?: (snapshot: CanvasSnapshot) => void;
}

export interface WorkspaceCanvasHandle {
  importTemplate: (template: CanvasTemplate) => void;
}

export type { CanvasSnapshot } from "@/types/canvas";

const EMPTY_DRAG_IMG_SRC =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
function CanvasFlow({
  canvasHandleRef,
  roomId,
  onSaveStatusChange,
  onCanvasSnapshotChange,
}: {
  canvasHandleRef: Ref<WorkspaceCanvasHandle>;
  roomId: string;
  onSaveStatusChange?: (status: SaveStatus) => void;
  onCanvasSnapshotChange?: (snapshot: CanvasSnapshot) => void;
}) {
  const rf = useReactFlow<CanvasNode, CanvasEdge>();
  const idCounterRef = useRef(0);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragImageRef = useRef<HTMLImageElement | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [resizingNodeId, setResizingNodeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<null | {
    payload: ShapePayload;
    x: number;
    y: number;
  }>(null);

  const updateMyPresence = useUpdateMyPresence();
  const moveRafRef = useRef<number | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const onMouseMove = useCallback(
    (e: ReactMouseEvent) => {
      const target = e.currentTarget as HTMLElement;
      const rect = target.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      lastPointRef.current = { x, y };

      if (moveRafRef.current !== null) return;
      moveRafRef.current = window.requestAnimationFrame(() => {
        moveRafRef.current = null;
        const point = lastPointRef.current;
        if (!point) return;
        updateMyPresence({ cursor: point });
      });
    },
    [updateMyPresence],
  );

  const onMouseLeave = useCallback(() => {
    lastPointRef.current = null;
    if (moveRafRef.current !== null) {
      window.cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    updateMyPresence({ cursor: null });
  }, [updateMyPresence]);

  const undo = useUndo();
  const redo = useRedo();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();

  useKeyboardShortcuts({
    reactFlow: rf,
    undo,
    redo,
  });

  const { nodes, edges, onNodesChange, onEdgesChange, onDelete } =
    useLiveblocksFlow<CanvasNode, CanvasEdge>({
      suspense: true,
      nodes: { initial: [] },
      edges: { initial: [] },
    });

  useEffect(() => {
    onCanvasSnapshotChange?.({ nodes, edges });
  }, [edges, nodes, onCanvasSnapshotChange]);

  const { recoverySnapshot, recoveryChecked, recoveryFailed, restoreCanvas, dismissRecovery, retryRecovery } =
    useCanvasRecovery({ roomId, nodes, edges, onNodesChange, onEdgesChange, onSaveStatusChange,
      onRestored: () => { setTimeout(() => rf.fitView({ duration: 300, padding: 0.15 }), 120); } });

  const { status: canvasSaveStatus, retry: retryCanvasSave } = useCanvasAutosave({
    nodes, edges, projectId: roomId, onStatusChange: onSaveStatusChange,
    enabled: recoveryChecked && (!recoverySnapshot || nodes.length > 0 || edges.length > 0),
  });

  const importTemplate = useCallback(
    (template: CanvasTemplate) => {
      setEditingNodeId(null);
      setResizingNodeId(null);
      setEditingEdgeId(null);

      const { nodeChanges, edgeChanges } = buildTemplateImportChanges(
        nodes,
        edges,
        template,
      );
      if (edgeChanges.length) onEdgesChange(edgeChanges);
      if (nodeChanges.length) onNodesChange(nodeChanges);

      window.requestAnimationFrame(() => {
        rf.fitView({ duration: 220, padding: 0.2 });
      });
    },
    [edges, nodes, onEdgesChange, onNodesChange, rf],
  );

  useImperativeHandle(
    canvasHandleRef,
    () => ({
      importTemplate,
    }),
    [importTemplate],
  );

  const { commitEdgeLabel, updateNodeLabel, updateNodeColors } = useCanvasEditing();

  const onDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const addShape = useCallback(
    (payload: ShapePayload, dropPoint?: { x: number; y: number }) => {
      const bounds = canvasRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const center = rf.screenToFlowPosition(dropPoint ?? {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      });
      const position = {
        x: center.x - payload.width / 2,
        y: center.y - payload.height / 2,
      };

      // Stagger repeated clicks so each new shape has a visible edge.
      if (!dropPoint) {
        while (nodes.some(({ position: p }) =>
          Math.abs(p.x - position.x) < 24 && Math.abs(p.y - position.y) < 24
        )) {
          position.x += 24;
          position.y += 24;
        }
      }

      const nextCounter = (idCounterRef.current += 1);
      const id = `${payload.shape}-${Date.now()}-${nextCounter}`;

      const newNode: CanvasNode = {
        id,
        type: "canvasNode",
        position,
        data: {
          label: "",
          color: DEFAULT_NODE_COLOR_PAIR.fill,
          textColor: DEFAULT_NODE_COLOR_PAIR.text,
          shape: payload.shape,
        },
        style: { width: payload.width, height: payload.height },
      };

      const changes: NodeChange<CanvasNode>[] = [
        { type: "add", item: newNode },
      ];
      onNodesChange(changes);
    },
    [nodes, onNodesChange, rf],
  );

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const raw = e.dataTransfer.getData(SHAPE_DND_MIME) ||
        e.dataTransfer.getData("text/plain");
      const payload = parseShapeDrop(raw);
      if (payload) addShape(payload, { x: e.clientX, y: e.clientY });
    },
    [addShape],
  );

  const onConnect: OnConnect = useCallback(
    (connection) => {
      const nextCounter = (idCounterRef.current += 1);
      const id = `e-${Date.now()}-${nextCounter}`;

      const newEdge: CanvasEdge = {
        id,
        type: "canvasEdge",
        source: connection.source ?? "",
        target: connection.target ?? "",
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
        data: { label: "" },
        markerEnd: { type: MarkerType.ArrowClosed },
        style: {
          stroke: "color-mix(in oklab, var(--foreground) 46%, transparent)",
          strokeWidth: 2,
        },
      };

      onEdgesChange([{ type: "add", item: newEdge }]);
    },
    [onEdgesChange],
  );

  const CanvasNodeType = useMemo(() => {
    return function CanvasNodeTypeInner(props: NodeProps<CanvasNode>) {
      return (
        <CanvasNodeRenderer
          {...props}
          editingNodeId={editingNodeId}
          resizingNodeId={resizingNodeId}
          setEditingNodeId={setEditingNodeId}
          setResizingNodeId={setResizingNodeId}
          updateNodeLabel={updateNodeLabel}
          updateNodeColors={updateNodeColors}
        />
      );
    };
  }, [
    editingNodeId,
    resizingNodeId,
    setResizingNodeId,
    updateNodeColors,
    updateNodeLabel,
  ]);

  const edgeTypes = useMemo(() => {
    return {
      canvasEdge: (props: EdgeProps<CanvasEdge>) => (
        <CanvasEdgeRenderer
          {...props}
          editing={editingEdgeId === props.id}
          onStartEditing={(edgeId) => setEditingEdgeId(edgeId)}
          onCommitLabel={(edgeId, label) => commitEdgeLabel(edgeId, label)}
          onStopEditing={() => setEditingEdgeId(null)}
        />
      ),
    };
  }, [commitEdgeLabel, editingEdgeId]);

  return (
    <div
      className="relative h-full w-full"
      ref={canvasRef}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <CanvasStatusBanners
        recoveryFailed={recoveryFailed}
        onRetryRecovery={retryRecovery}
        canvasSaveStatus={canvasSaveStatus}
        recoveryChecked={recoveryChecked}
        onRetryCanvasSave={retryCanvasSave}
        recoverySnapshot={recoverySnapshot}
        nodeCount={nodes.length}
        edgeCount={edges.length}
        onRestoreCanvas={restoreCanvas}
        onDismissRecovery={dismissRecovery}
      />
      <Image
        ref={dragImageRef}
        src={EMPTY_DRAG_IMG_SRC}
        alt=""
        aria-hidden
        className="pointer-events-none fixed left-0 top-0 h-px w-px opacity-0"
        draggable={false}
        width={0}
        height={0}
      />
      {dragPreview ? (
        <div
          className="pointer-events-none fixed z-200"
          style={{
            left: dragPreview.x,
            top: dragPreview.y,
            width: dragPreview.payload.width,
            height: dragPreview.payload.height,
            transform: "translate(-50%, -50%)",
          }}
        >
          <CanvasShapeVisual
            variant="ghost"
            shape={dragPreview.payload.shape}
            fill={DEFAULT_NODE_COLOR_PAIR.fill}
          />
        </div>
      ) : null}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDelete={onDelete}
        onMouseMove={onMouseMove}
        onMouseLeave={onMouseLeave}
        onEdgeDoubleClick={(e, edge) => {
          e.preventDefault();
          e.stopPropagation();
          setEditingEdgeId(edge.id);
        }}
        // React Flow v12 defaults deleteKeyCode to "Backspace" only.
        // Adding "Delete" makes the keyboard Delete key work for selected elements.
        deleteKeyCode={["Backspace", "Delete"]}
        minZoom={0.05}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={42}
        fitView
        nodeTypes={{ canvasNode: CanvasNodeType }}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={{
          type: "canvasEdge",
          markerEnd: { type: MarkerType.ArrowClosed },
          style: {
            stroke: "color-mix(in oklab, var(--foreground) 46%, transparent)",
            strokeWidth: 2,
          },
        }}
        nodesDraggable={!editingNodeId && !resizingNodeId}
        panOnDrag={!editingNodeId && !resizingNodeId}
        edgesFocusable={!editingEdgeId}
        panOnScroll={!editingEdgeId}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1.25} />
      </ReactFlow>

      <CanvasGenerationOverlay
        isCanvasEmpty={nodes.length === 0 && edges.length === 0}
      />

      <PresenceCursors />
      <PresenceAvatarGroup />

      <CanvasViewportControls
        reactFlow={rf}
        undo={undo}
        redo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
      />

      <ShapeToolbar
        onAddShape={addShape}
        getDragImageEl={() => dragImageRef.current}
        onDragPreviewChange={setDragPreview}
      />
    </div>
  );
}

interface CanvasInnerProps {
  roomId: string;
  onSaveStatusChange?: (status: SaveStatus) => void;
  onCanvasSnapshotChange?: (snapshot: CanvasSnapshot) => void;
}

const CanvasInner = forwardRef<WorkspaceCanvasHandle, CanvasInnerProps>(
  function CanvasInnerInner(
    { roomId, onSaveStatusChange, onCanvasSnapshotChange },
    ref,
  ) {
    return (
      <ReactFlowProvider>
        <CanvasFlow
          canvasHandleRef={ref}
          roomId={roomId}
          onSaveStatusChange={onSaveStatusChange}
          onCanvasSnapshotChange={onCanvasSnapshotChange}
        />
      </ReactFlowProvider>
    );
  },
);

export function WorkspaceCanvasLoading() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="rounded-2xl border border-border-default/70 bg-elevated/35 px-6 py-4 text-sm text-muted-foreground shadow-[0_0_0_1px_color-mix(in_oklab,var(--accent-primary)_12%,transparent)] backdrop-blur-[2px]">
        Loading canvas…
      </div>
    </div>
  );
}

export function WorkspaceCanvasErrorFallback() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="max-w-md rounded-2xl border border-destructive/40 bg-destructive/10 px-6 py-4 text-sm text-foreground">
        Live collaboration failed to connect. Try refreshing.
      </div>
    </div>
  );
}

export const WorkspaceCanvas = forwardRef<
  WorkspaceCanvasHandle,
  WorkspaceCanvasProps
>(function WorkspaceCanvasInner(
  { roomId, onSaveStatusChange, onCanvasSnapshotChange },
  ref,
) {
  return (
    <CanvasInner
      ref={ref}
      roomId={roomId}
      onSaveStatusChange={onSaveStatusChange}
      onCanvasSnapshotChange={onCanvasSnapshotChange}
    />
  );
});
