import { useEffect } from "react";
import type { Edge, Node, ReactFlowInstance } from "@xyflow/react";

import { resolveCanvasKeyboardAction } from "@/lib/canvas-keyboard-shortcuts";

export interface UseKeyboardShortcutsArgs<
  TNode extends Node = Node,
  TEdge extends Edge = Edge,
> {
  reactFlow: Pick<
    ReactFlowInstance<TNode, TEdge>,
    "zoomIn" | "zoomOut" | "fitView"
  >;
  undo: () => void;
  redo: () => void;
}

export function useKeyboardShortcuts<TNode extends Node, TEdge extends Edge>({
  reactFlow,
  undo,
  redo,
}: UseKeyboardShortcutsArgs<TNode, TEdge>) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolveCanvasKeyboardAction(e);
      if (!action) return;

      e.preventDefault();
      switch (action) {
        case "zoom-in":
          reactFlow.zoomIn({ duration: 160 });
          break;
        case "zoom-out":
          reactFlow.zoomOut({ duration: 160 });
          break;
        case "undo":
          undo();
          break;
        case "redo":
          redo();
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [reactFlow, redo, undo]);
}

