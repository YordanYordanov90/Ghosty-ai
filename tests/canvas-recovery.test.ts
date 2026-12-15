import assert from "node:assert/strict";
import test from "node:test";
import { CANVAS_TEMPLATES } from "../components/editor/starter-templates";
import {
  assertRecoverySnapshot,
  canApplyRecovery,
  recoverySnapshotToOffer,
  shouldProbeSavedCanvas,
} from "../lib/canvas-recovery-policy";

const saved = CANVAS_TEMPLATES[0];

test("recovery probes only when the local Liveblocks view is empty", () => {
  assert.equal(shouldProbeSavedCanvas(0, 0), true);
  assert.equal(shouldProbeSavedCanvas(1, 0), false);
  assert.equal(shouldProbeSavedCanvas(0, 1), false);
});

test("recovery distinguishes an intentional clear from restorable backup data", () => {
  assert.equal(
    recoverySnapshotToOffer({
      snapshot: { nodes: [], edges: [] },
      graphVersionAtStart: 1,
      graphVersionNow: 1,
      liveRoomEmpty: true,
    }),
    null,
  );
  const offer = recoverySnapshotToOffer({
    snapshot: saved,
    graphVersionAtStart: 2,
    graphVersionNow: 2,
    liveRoomEmpty: true,
  });
  assert.deepEqual(offer, saved);
});

test("recovery aborts when collaborators edited or the user changed the graph during the probe", () => {
  assert.equal(
    recoverySnapshotToOffer({
      snapshot: saved,
      graphVersionAtStart: 1,
      graphVersionNow: 2,
      liveRoomEmpty: true,
    }),
    null,
  );
  assert.equal(
    recoverySnapshotToOffer({
      snapshot: saved,
      graphVersionAtStart: 1,
      graphVersionNow: 1,
      liveRoomEmpty: false,
    }),
    null,
  );
});

test("restore applies only into an empty live room with a pending snapshot", () => {
  assert.equal(canApplyRecovery(true, saved), true);
  assert.equal(canApplyRecovery(false, saved), false);
  assert.equal(canApplyRecovery(true, null), false);
});

test("invalid recovery payloads are rejected", () => {
  assert.throws(() => assertRecoverySnapshot({ nodes: "bad", edges: [] }), /Invalid canvas recovery/);
});