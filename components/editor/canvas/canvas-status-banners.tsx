"use client";

import type { CanvasSnapshot } from "@/types/canvas";
import type { SaveStatus } from "@/hooks/use-canvas-autosave";

export interface CanvasStatusBannersProps {
  recoveryFailed: boolean;
  onRetryRecovery: () => void;
  canvasSaveStatus: SaveStatus;
  recoveryChecked: boolean;
  onRetryCanvasSave: () => void;
  recoverySnapshot: CanvasSnapshot | null;
  nodeCount: number;
  edgeCount: number;
  onRestoreCanvas: () => void;
  onDismissRecovery: () => void;
}

export function CanvasStatusBanners({
  recoveryFailed,
  onRetryRecovery,
  canvasSaveStatus,
  recoveryChecked,
  onRetryCanvasSave,
  recoverySnapshot,
  nodeCount,
  edgeCount,
  onRestoreCanvas,
  onDismissRecovery,
}: CanvasStatusBannersProps) {
  const canvasEmpty = nodeCount === 0 && edgeCount === 0;

  return (
    <>
      {recoveryFailed ? (
        <div className="absolute right-4 bottom-4 z-30 rounded-lg border border-border bg-background p-3 text-sm">
          Canvas recovery unavailable.{" "}
          <button type="button" onClick={onRetryRecovery} className="text-brand">
            Retry
          </button>
        </div>
      ) : null}
      {canvasSaveStatus === "error" && recoveryChecked ? (
        <div className="absolute right-4 bottom-4 z-30 rounded-lg border border-border bg-background p-3 text-sm">
          Canvas save failed.{" "}
          <button type="button" onClick={onRetryCanvasSave} className="text-brand">
            Retry
          </button>
        </div>
      ) : null}
      {recoverySnapshot && canvasEmpty ? (
        <div className="absolute left-4 top-4 z-30 flex items-center gap-2 rounded-lg border border-border bg-background p-3 text-sm">
          <span>A saved canvas is available.</span>
          <button type="button" onClick={onRestoreCanvas} className="text-brand">
            Restore
          </button>
          <button type="button" onClick={onDismissRecovery} className="text-muted-text">
            Dismiss
          </button>
        </div>
      ) : null}
    </>
  );
}