import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { listProjectArtifactPaths } from "../lib/project-artifact-paths";

test("project cleanup targets canvas, indexed specs and operation markdown paths", () => {
  const projectId = randomUUID();
  const operationId = randomUUID();
  const paths = listProjectArtifactPaths(
    { id: projectId, canvasJsonPath: "https://blob/canvas-old.json" },
    [{ path: "https://blob/spec-indexed.md" }],
    [{ id: operationId }],
  );
  assert.deepEqual(paths.sort(), [
    `canvas/${projectId}.json`,
    `https://blob/canvas-old.json`,
    `https://blob/spec-indexed.md`,
    `specs/${projectId}/${operationId}.md`,
  ].sort());
  assert.equal(listProjectArtifactPaths({ id: projectId, canvasJsonPath: null }, [], []).length, 1);
  assert.equal(listProjectArtifactPaths({ id: projectId, canvasJsonPath: "canvas-dup" }, [], []).length, 2);
});