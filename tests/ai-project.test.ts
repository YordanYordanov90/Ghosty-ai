import assert from "node:assert/strict";
import test from "node:test";

import { designAgentPayloadSchema, designAgentTaskPayloadSchema } from "../lib/design-agent-payload";
import { specAgentTaskPayloadSchema, specAgentWirePayloadSchema } from "../lib/spec-agent-payload";

const roomId = "a41b1bb4-23a5-43ad-84f4-de936a64e230";
const reservationId = "503c38b8-4375-4aea-b66b-b65a00670cc1";
const otherProject = "ca16d5d9-352b-419e-807c-98662c8749ac";

for (const [name, schema] of [
  ["design", designAgentPayloadSchema],
  ["spec", specAgentWirePayloadSchema],
] as const) {
  const request = { roomId, prompt: "Draw a queue" };

  test(`${name} accepts the editor's room UUID`, () => {
    assert.equal(schema.parse(request).roomId, roomId);
  });

  test(`${name} rejects inconsistent references before dispatch`, () => {
    assert.equal(schema.safeParse({ ...request, projectId: otherProject }).success, false);
  });

  test(`${name} rejects non-project room names`, () => {
    assert.equal(schema.safeParse({ ...request, roomId: "example" }).success, false);
  });
}

test("spec worker validates the authorized project independently", () => {
  assert.equal(specAgentTaskPayloadSchema.safeParse({ roomId, reservationId }).success, false);
  assert.equal(specAgentTaskPayloadSchema.safeParse({ roomId, reservationId, projectId: otherProject }).success, false);
  const job = specAgentTaskPayloadSchema.parse({ roomId, reservationId, projectId: roomId });
  assert.deepEqual(job.nodes, []);
  assert.equal(job.projectId, roomId);
});

test("design worker requires a matching project and canonicalizes UUIDs", () => {
  const request = { roomId, reservationId, prompt: "Draw a queue" };
  assert.equal(designAgentTaskPayloadSchema.safeParse(request).success, false);
  assert.equal(designAgentTaskPayloadSchema.safeParse({ ...request, projectId: otherProject }).success, false);
  const job = designAgentTaskPayloadSchema.parse({ ...request, projectId: roomId.toUpperCase() });
  assert.equal(job.projectId, roomId);
  assert.equal(job.roomId, roomId);
});
