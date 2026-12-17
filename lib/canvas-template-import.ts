import type { EdgeChange, NodeChange } from "@xyflow/react";

import type { CanvasTemplate } from "@/components/editor/starter-templates";
import type { CanvasEdge, CanvasNode } from "@/types/canvas";

export function buildTemplateImportChanges(
  currentNodes: CanvasNode[],
  currentEdges: CanvasEdge[],
  template: CanvasTemplate,
): {
  nodeChanges: NodeChange<CanvasNode>[];
  edgeChanges: EdgeChange<CanvasEdge>[];
} {
  const edgeChanges: EdgeChange<CanvasEdge>[] = [
    ...currentEdges.map(
      (edge) =>
        ({
          type: "remove",
          id: edge.id,
        }) satisfies EdgeChange<CanvasEdge>,
    ),
    ...template.edges.map(
      (item) =>
        ({
          type: "add",
          item,
        }) satisfies EdgeChange<CanvasEdge>,
    ),
  ];

  const nodeChanges: NodeChange<CanvasNode>[] = [
    ...currentNodes.map(
      (node) =>
        ({
          type: "remove",
          id: node.id,
        }) satisfies NodeChange<CanvasNode>,
    ),
    ...template.nodes.map(
      (item) =>
        ({
          type: "add",
          item,
        }) satisfies NodeChange<CanvasNode>,
    ),
  ];

  return { nodeChanges, edgeChanges };
}