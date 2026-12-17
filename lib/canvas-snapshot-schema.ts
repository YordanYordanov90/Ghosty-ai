import { z } from "zod";
import { CANVAS_EDGE_TYPE, CANVAS_NODE_SHAPES, CANVAS_NODE_TYPE } from "@/types/canvas";

export const MAX_CANVAS_BYTES = 2 * 1024 * 1024;
const id = z.string().min(1).max(200);
const position = z.object({ x: z.number().finite(), y: z.number().finite() });
const node = z.object({
  id, type: z.literal(CANVAS_NODE_TYPE).optional(), position,
  data: z.object({
    label: z.string().max(2000), shape: z.enum(CANVAS_NODE_SHAPES),
    color: z.string().max(80), textColor: z.string().max(80).optional(),
  }).passthrough(),
}).passthrough();
const edge = z.object({
  id, type: z.literal(CANVAS_EDGE_TYPE).optional(), source: id, target: id,
  data: z.object({ label: z.string().max(2000).optional() }).passthrough().optional(),
}).passthrough();

export const canvasSnapshotSchema = z.object({
  nodes: z.array(node).max(500), edges: z.array(edge).max(1000),
}).strict().superRefine((snapshot, context) => {
  const ids = new Set(snapshot.nodes.map(item => item.id));
  const edgeIds = new Set(snapshot.edges.map(item => item.id));
  if (ids.size !== snapshot.nodes.length || edgeIds.size !== snapshot.edges.length) {
    context.addIssue({ code: "custom", message: "Duplicate graph IDs" });
  }
  if (snapshot.edges.some(item => !ids.has(item.source) || !ids.has(item.target))) {
    context.addIssue({ code: "custom", message: "Edge references a missing node" });
  }
  if (new TextEncoder().encode(JSON.stringify(snapshot)).length > MAX_CANVAS_BYTES) {
    context.addIssue({ code: "custom", message: "Canvas exceeds the size limit" });
  }
});

export type ValidCanvasSnapshot = z.infer<typeof canvasSnapshotSchema>;

/** Validates a persisted or shared graph before save, recovery, or audit. */
export function parseCanvasSnapshot(value: unknown) {
  return canvasSnapshotSchema.safeParse(value);
}
