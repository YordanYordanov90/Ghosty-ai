/**
 * Pure rules for when the Specs tab should refresh or poll in the background.
 * Keeps tab switches and a closed sidebar from hitting the specs API.
 */
export function shouldRunSpecsTabBackgroundWork(input: {
  projectId?: string;
  sidebarOpen: boolean;
  isActive: boolean;
}): boolean {
  return Boolean(input.projectId && input.sidebarOpen && input.isActive);
}

/** Poll the spec list while a generation is in flight, but not when idle or failed. */
export function shouldPollSpecsListDuringRun(runPhase: string): boolean {
  return runPhase !== "idle" && runPhase !== "failed";
}