export type DesignApplyResume = "already_applied" | "uncertain" | "ready";

export function resumeDesignApply(state: "applying" | "applied" | null): DesignApplyResume {
  if (state === "applied") return "already_applied";
  if (state === "applying") return "uncertain";
  return "ready";
}