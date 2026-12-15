import type { CanvasSnapshot } from "@/types/canvas";

/** Skip the blob probe when Liveblocks already has content for this client. */
export function shouldProbeSavedCanvas(nodeCount: number, edgeCount: number) {
  return nodeCount === 0 && edgeCount === 0;
}

export function assertRecoverySnapshot(value: unknown): asserts value is CanvasSnapshot {
  if (
    !value
    || typeof value !== "object"
    || !Array.isArray((value as CanvasSnapshot).nodes)
    || !Array.isArray((value as CanvasSnapshot).edges)
  ) {
    throw new Error("Invalid canvas recovery");
  }
}

/**
 * Decide whether to offer a manual restore after fetching Blob storage.
 * Liveblocks stays authoritative: abort when the room changed or the user edited locally.
 * An empty saved graph is not offered — that is an intentional clear or a new project.
 */
export function recoverySnapshotToOffer(input: {
  snapshot: unknown;
  graphVersionAtStart: number;
  graphVersionNow: number;
  liveRoomEmpty: boolean;
}): CanvasSnapshot | null {
  assertRecoverySnapshot(input.snapshot);
  if (input.graphVersionAtStart !== input.graphVersionNow) return null;
  if (!input.liveRoomEmpty) return null;
  if (!input.snapshot.nodes.length && !input.snapshot.edges.length) return null;
  return input.snapshot;
}

export function canApplyRecovery(liveRoomEmpty: boolean, snapshot: CanvasSnapshot | null) {
  return Boolean(snapshot && liveRoomEmpty);
}