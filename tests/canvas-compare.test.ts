import assert from "node:assert/strict";
import test from "node:test";
import { sameCanvasContent } from "../lib/canvas-compare";

const node = { id: "n", position: { x: 1, y: 2 },
  data: { label: "API", shape: "rectangle", color: "#123" }, style: { width: 200, height: 100 } };

test("compares shared content while ignoring local selection and order", () => {
  const other = { ...node, id: "other" };
  const storage = { flow: { nodes: { other, n: node }, edges: {} } };
  assert.equal(sameCanvasContent({ nodes: [{ ...node, selected: true }, other], edges: [] }, storage), true);
  assert.equal(sameCanvasContent({ nodes: [{ ...node, position: { x: 9, y: 2 } }, other], edges: [] }, storage), false);
  assert.equal(sameCanvasContent({ nodes: [], edges: [] }, storage), false);
  assert.equal(sameCanvasContent({ nodes: [], edges: [] }, { flow: { nodes: {}, edges: {} } }), true);
});
