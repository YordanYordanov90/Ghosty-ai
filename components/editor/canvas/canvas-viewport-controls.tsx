"use client";

import type { Edge, Node, ReactFlowInstance } from "@xyflow/react";
import { Minus, Plus, Redo2, Scan, Undo2 } from "lucide-react";

import { cn } from "@/lib/utils";

export interface CanvasViewportControlsProps<
  TNode extends Node = Node,
  TEdge extends Edge = Edge,
> {
  reactFlow: Pick<ReactFlowInstance<TNode, TEdge>, "zoomIn" | "zoomOut" | "fitView">;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function CanvasViewportControls<TNode extends Node, TEdge extends Edge>({
  reactFlow,
  undo,
  redo,
  canUndo,
  canRedo,
}: CanvasViewportControlsProps<TNode, TEdge>) {
  return (
    <div className="pointer-events-auto absolute bottom-5 left-5 z-10">
      <div className="flex items-center gap-1.5 rounded-full border border-border/70 bg-background/70 px-2 py-2 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.7)] backdrop-blur-md">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => reactFlow.zoomOut({ duration: 160 })}
            className="inline-flex size-10 items-center justify-center rounded-full border border-border/60 bg-elevated/40 text-foreground/90 transition hover:bg-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <Minus className="size-4.5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Fit view"
            title="Fit view"
            onClick={() => reactFlow.fitView({ duration: 220 })}
            className="inline-flex size-10 items-center justify-center rounded-full border border-border/60 bg-elevated/40 text-foreground/90 transition hover:bg-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <Scan className="size-4.5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => reactFlow.zoomIn({ duration: 160 })}
            className="inline-flex size-10 items-center justify-center rounded-full border border-border/60 bg-elevated/40 text-foreground/90 transition hover:bg-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <Plus className="size-4.5" aria-hidden />
          </button>
        </div>

        <div aria-hidden className="mx-1 h-6 w-px bg-border/60" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Undo"
            title="Undo"
            onClick={undo}
            disabled={!canUndo}
            className={cn(
              "inline-flex size-10 items-center justify-center rounded-full border border-border/60 bg-elevated/40 text-foreground/90 transition",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
              canUndo ? "hover:bg-elevated/60" : "opacity-45",
            )}
          >
            <Undo2 className="size-4.5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Redo"
            title="Redo"
            onClick={redo}
            disabled={!canRedo}
            className={cn(
              "inline-flex size-10 items-center justify-center rounded-full border border-border/60 bg-elevated/40 text-foreground/90 transition",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
              canRedo ? "hover:bg-elevated/60" : "opacity-45",
            )}
          >
            <Redo2 className="size-4.5" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}