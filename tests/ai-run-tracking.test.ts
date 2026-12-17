import assert from "node:assert/strict";
import test from "node:test";
import {
  effectiveSpecRunPhase,
  isOperationExpired,
  isTerminalRunStatus,
  mapRunStatusToSpecPhase,
  resolveOperationRecovery,
  resolveTokenRefreshResponse,
  shouldAnnounceTerminalRun,
  shouldConfirmExpectedSpec,
  statusToUserMessage,
} from "../lib/ai-run-tracking";

test("terminal run settlement waits for subscription recovery", () => {
  const runId = "run_123";
  assert.equal(isTerminalRunStatus("COMPLETED"), true);
  assert.equal(isTerminalRunStatus("EXECUTING"), false);
  assert.equal(shouldAnnounceTerminalRun({
    status: "FAILED",
    subscriptionError: new Error("socket closed"),
    announcedRunId: null,
    runId,
  }), false);
  assert.equal(shouldAnnounceTerminalRun({
    status: "FAILED",
    subscriptionError: null,
    announcedRunId: null,
    runId,
  }), true);
  assert.equal(shouldAnnounceTerminalRun({
    status: "FAILED",
    subscriptionError: null,
    announcedRunId: runId,
    runId,
  }), false);
  assert.equal(shouldAnnounceTerminalRun({
    status: "EXECUTING",
    subscriptionError: null,
    announcedRunId: null,
    runId,
  }), false);
});

test("operation recovery tracks pending runs and clears revoked operations", () => {
  const expected = { projectId: "proj", kind: "design" as const };
  assert.equal(resolveOperationRecovery(403, null, expected), "clear");
  assert.equal(resolveOperationRecovery(500, null, expected), "retry_later");
  assert.equal(resolveOperationRecovery(200, {
    projectId: "proj",
    kind: "design",
    runId: null,
    expired: false,
  }, expected), "wait_for_run");
  assert.equal(resolveOperationRecovery(200, {
    projectId: "proj",
    kind: "design",
    runId: "run_abc",
    expired: false,
  }, expected), "track");
  assert.equal(resolveOperationRecovery(200, {
    projectId: "other",
    kind: "design",
    runId: "run_abc",
    expired: false,
  }, expected), "clear");
  assert.equal(resolveOperationRecovery(200, {
    projectId: "proj",
    kind: "design",
    runId: null,
    expired: true,
  }, expected), "clear");
});

test("token refresh distinguishes revoked access from renewal retries", () => {
  assert.equal(resolveTokenRefreshResponse(403, null), "revoked");
  assert.equal(resolveTokenRefreshResponse(200, "public_token"), "renewed");
  assert.equal(resolveTokenRefreshResponse(500, null), "retry");
});

test("spec completion only announces the expected artifact once", () => {
  const expected = "11111111-1111-4111-8111-111111111111";
  assert.equal(shouldConfirmExpectedSpec(expected, [expected]), true);
  assert.equal(shouldConfirmExpectedSpec(expected, ["22222222-2222-4222-8222-222222222222"]), false);
  assert.equal(shouldConfirmExpectedSpec(null, [expected]), false);
  assert.equal(statusToUserMessage("CANCELED"), "Generation was canceled.");
  assert.equal(statusToUserMessage("COMPLETED"), null);
  assert.equal(mapRunStatusToSpecPhase("QUEUED"), "queued");
  assert.equal(mapRunStatusToSpecPhase("EXECUTING"), "executing");
  assert.equal(mapRunStatusToSpecPhase("COMPLETED"), null);
});

test("operation expiry ignores recorded runs", () => {
  const past = new Date(Date.now() - 60_000);
  assert.equal(isOperationExpired(past, null), true);
  assert.equal(isOperationExpired(past, "run_saved"), false);
});

test("restored spec runs show executing before realtime status arrives", () => {
  const runId = "run_restored";
  assert.equal(effectiveSpecRunPhase("idle", runId, null), "executing");
  assert.equal(effectiveSpecRunPhase("idle", runId, runId), "idle");
  assert.equal(effectiveSpecRunPhase("finalizing", runId, null), "finalizing");
});