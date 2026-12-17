import assert from "node:assert/strict";
import test from "node:test";
import { AbortTaskRunError } from "@trigger.dev/sdk";
import { isTransientAiError } from "../lib/ai-retry";

test("only known temporary failures are retried", () => {
  assert.equal(isTransientAiError({ statusCode: 429 }), true);
  assert.equal(isTransientAiError({ cause: { code: "40001" } }), true);
  assert.equal(isTransientAiError({ status: 503 }), true);
  assert.equal(isTransientAiError({ status: 401 }), false);
  assert.equal(isTransientAiError(new Error("invalid output")), false);
  assert.equal(isTransientAiError(null), false);
  assert.equal(isTransientAiError(new AbortTaskRunError("permanent")), false);
  assert.equal(isTransientAiError({ name: "BlobServiceRateLimited" }), true);
  assert.equal(isTransientAiError({ status: 400 }), false);
});
