import assert from "node:assert/strict";
import test from "node:test";
import { CANVAS_TEMPLATES } from "../components/editor/starter-templates";
import {
  applyDesignAgentActions,
  designAgentPlanSchema,
} from "../lib/design-agent-schema";
import { parseCanvasSnapshot } from "../lib/canvas-snapshot-schema";
import type { CanvasEdge, CanvasNode } from "../types/canvas";

function mockDesignFlow() {
  const nodes = new Map<string, CanvasNode>();
  const edges = new Map<string, CanvasEdge>();
  return {
    get nodes() {
      return Array.from(nodes.values());
    },
    get edges() {
      return Array.from(edges.values());
    },
    addNode(node: CanvasNode) {
      nodes.set(node.id, node);
    },
    updateNode(id: string, update: Partial<CanvasNode> | ((node: CanvasNode) => CanvasNode)) {
      const current = nodes.get(id);
      if (!current) return;
      nodes.set(id, typeof update === "function" ? update(current) : { ...current, ...update });
    },
    removeNode(id: string) {
      nodes.delete(id);
    },
    addEdge(edge: CanvasEdge) {
      edges.set(edge.id, edge);
    },
    removeEdge(id: string) {
      edges.delete(id);
    },
    removeEdges(ids: string[]) {
      ids.forEach(id => edges.delete(id));
    },
  };
}

test("starter templates satisfy the proposed snapshot contract", () => {
  for (const { nodes, edges } of CANVAS_TEMPLATES) {
    assert.equal(parseCanvasSnapshot({ nodes, edges }).success, true);
  }
});

test("rejects duplicate IDs, missing endpoints and invalid positions", () => {
  const { nodes, edges } = CANVAS_TEMPLATES[0];
  assert.equal(parseCanvasSnapshot({ nodes: [...nodes, nodes[0]], edges }).success, false);
  assert.equal(parseCanvasSnapshot({ nodes, edges: [{ ...edges[0], target: "missing" }] }).success, false);
  assert.equal(parseCanvasSnapshot({ nodes: [{ ...nodes[0], position: { x: Infinity, y: 1 } }], edges: [] }).success, false);
});

test("accepts an AI-created node and an intentional empty canvas", () => {
  const node = { id: "api", type: "canvasNode", position: { x: 0, y: 0 },
    data: { label: "API", shape: "rectangle", color: "#1F1F1F", textColor: "#EDEDED" },
    style: { width: 220, height: 120 } };
  assert.equal(parseCanvasSnapshot({ nodes: [node], edges: [] }).success, true);
  assert.equal(parseCanvasSnapshot({ nodes: [], edges: [] }).success, true);
});

test("graphs produced by the design agent satisfy the snapshot contract", () => {
  const plan = designAgentPlanSchema.parse({
    summary: "Add a service edge",
    actions: [
      { type: "addNode", id: "api", label: "API", shape: "rectangle", x: 0, y: 0 },
      { type: "addNode", id: "db", label: "Database", shape: "cylinder", x: 320, y: 40, colorIndex: 3 },
      { type: "addEdge", id: "api-db", source: "api", target: "db", label: "reads" },
      { type: "resizeNode", id: "db", width: 200, height: 160 },
      { type: "moveNode", id: "api", x: 40, y: 80 },
    ],
  });
  const flow = mockDesignFlow();
  applyDesignAgentActions(flow as never, plan.actions);
  const snapshot = { nodes: flow.nodes, edges: flow.edges };
  assert.equal(parseCanvasSnapshot(snapshot).success, true);
});