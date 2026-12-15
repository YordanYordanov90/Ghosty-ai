"use client";

import { Loader2 } from "lucide-react";

export type SpecRunPhase = "idle" | "starting" | "queued" | "executing" | "finalizing" | "failed";
const labels: Record<SpecRunPhase, string> = {
  idle: "", starting: "Starting…", queued: "Queued…", executing: "Running…",
  finalizing: "Finalizing…", failed: "Failed",
};

export function SpecGenerationStatus({ visible, phase, completed }: {
  visible: boolean; phase: SpecRunPhase; completed: boolean;
}) {
  if (!visible || (phase === "idle" && !completed)) return null;
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-surface-border/70 bg-base/40 px-3 py-2 text-xs text-muted-text">
      {phase !== "idle" && phase !== "failed" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      <span className="truncate">{completed ? "Completed" : labels[phase]}</span>
    </div>
  );
}
