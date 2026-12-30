import test from "node:test";
import assert from "node:assert/strict";
import { checkAiLimits, aiLimits, utcDayStart } from "../lib/ai-limits";
import { designAgentTaskPayloadSchema } from "../lib/design-agent-payload";
import { specAgentTaskPayloadSchema } from "../lib/spec-agent-payload";

const now = Date.parse("2026-12-14T23:59:55.000Z");
const limits = { ...aiLimits, design: 2, spec: 1, cooldownSeconds: 10 };
const idle = { used: 0, busy: false, lastRequest: null };

test("separate daily budgets reset at midnight UTC", () => {
  const usage = { ...idle, used: 1 };
  assert.equal(checkAiLimits("design", now, usage, limits), null);
  const denial = checkAiLimits("spec", now, usage, limits);
  assert.equal(denial?.status, 429);
  assert.equal(denial?.retryAfter, 5);
  assert.equal(utcDayStart(now + 5000), now + 5000);
});

test("cooldown crosses midnight and rounds up partial seconds", () => {
  const usage = { ...idle, lastRequest: now };
  assert.equal(checkAiLimits("design", now + 9999, usage, limits)?.retryAfter, 1);
  assert.equal(checkAiLimits("spec", now + 10000, usage, limits), null);
});

test("an active user or project blocks new jobs", () => {
  assert.equal(checkAiLimits("spec", now, { ...idle, busy: true }, limits)?.status, 409);
});

test("both workers require a reservation", () => {
  const roomId = "2f4180c4-f2dc-4a05-acac-8657ffacb191";
  for (const schema of [designAgentTaskPayloadSchema, specAgentTaskPayloadSchema]) {
    assert.equal(schema.safeParse({ roomId, projectId: roomId, prompt: "test" }).success, false);
  }
});
