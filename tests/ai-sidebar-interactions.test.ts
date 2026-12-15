import assert from "node:assert/strict";
import test from "node:test";

import {
  shouldPollSpecsListDuringRun,
  shouldRunSpecsTabBackgroundWork,
} from "../lib/ai-sidebar-interactions";

test("specs tab background refresh requires an open, active tab with a project", () => {
  const projectId = "550e8400-e29b-41d4-a716-446655440000";
  assert.equal(
    shouldRunSpecsTabBackgroundWork({
      projectId,
      sidebarOpen: true,
      isActive: true,
    }),
    true,
  );
  assert.equal(
    shouldRunSpecsTabBackgroundWork({
      projectId,
      sidebarOpen: false,
      isActive: true,
    }),
    false,
  );
  assert.equal(
    shouldRunSpecsTabBackgroundWork({
      projectId,
      sidebarOpen: true,
      isActive: false,
    }),
    false,
  );
  assert.equal(
    shouldRunSpecsTabBackgroundWork({
      projectId: undefined,
      sidebarOpen: true,
      isActive: true,
    }),
    false,
  );
});

test("spec list polling runs only while a generation is in flight", () => {
  assert.equal(shouldPollSpecsListDuringRun("executing"), true);
  assert.equal(shouldPollSpecsListDuringRun("finalizing"), true);
  assert.equal(shouldPollSpecsListDuringRun("idle"), false);
  assert.equal(shouldPollSpecsListDuringRun("failed"), false);
});