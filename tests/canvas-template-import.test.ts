import assert from "node:assert/strict";
import test from "node:test";

import { CANVAS_TEMPLATES } from "../components/editor/starter-templates";
import { buildTemplateImportChanges } from "../lib/canvas-template-import";
import type { CanvasEdge, CanvasNode } from "../types/canvas";

const template = CANVAS_TEMPLATES[0];

test("template import removes existing graph elements before adding the template", () => {
  const existingNodes: CanvasNode[] = [
    {
      id: "old-node",
      type: "canvasNode",
      position: { x: 0, y: 0 },
      data: { label: "keep-me-out", color: "#fff", textColor: "#000", shape: "rectangle" },
    },
  ];
  const existingEdges: CanvasEdge[] = [
    {
      id: "old-edge",
      type: "canvasEdge",
      source: "old-node",
      target: "old-node",
      data: { label: "" },
    },
  ];

  const { nodeChanges, edgeChanges } = buildTemplateImportChanges(
    existingNodes,
    existingEdges,
    template,
  );

  assert.equal(
    nodeChanges.filter((change) => change.type === "remove").length,
    1,
  );
  assert.equal(
    edgeChanges.filter((change) => change.type === "remove").length,
    1,
  );
  assert.equal(
    nodeChanges.filter((change) => change.type === "add").length,
    template.nodes.length,
  );
  assert.equal(
    edgeChanges.filter((change) => change.type === "add").length,
    template.edges.length,
  );
  assert.ok(
    !nodeChanges.some(
      (change) => change.type === "add" && change.item.id === "old-node",
    ),
  );
});