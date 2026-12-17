import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { eq } from "drizzle-orm";
import { tasks } from "@trigger.dev/sdk";
import { projects, aiUsage } from "../drizzle/schema";
import { aiLimits } from "../lib/ai-limits";
import type { dispatchSmokeTask } from "../trigger/dispatch-smoke";

const url = process.env.AI_TEST_DATABASE_URL;
const secret = process.env.TRIGGER_SECRET_KEY?.trim();
const live =
  process.env.AI_TEST_TRIGGER_LIVE === "1" &&
  url &&
  secret &&
  !secret.includes("dummy") &&
  process.env.TRIGGER_PROJECT_REF?.trim();

test("live Trigger.dev dispatch reuses idempotency key after a lost response", { skip: !live }, async (t) => {
  process.env.DATABASE_URL = url;
  process.env.AI_COOLDOWN_SECONDS = "0";
  const { db } = await import("../lib/db");
  const { dispatchAiJob } = await import("../lib/ai-dispatch");
  const user = randomUUID();
  const projectId = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(eq(aiUsage.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.$client.end();
  });
  await db.insert(projects).values({ id: projectId, ownerId: user, name: "Live dispatch" });

  const operation = { id: randomUUID(), payload: { probe: "dispatch-smoke" } };
  let acceptedRunId: string | undefined;
  const lost = await dispatchAiJob(user, projectId, "spec", async (reservationId) => {
    const handle = await tasks.trigger<typeof dispatchSmokeTask>(
      "dispatch-smoke",
      undefined,
      { idempotencyKey: reservationId, ttl: aiLimits.queueSeconds },
    );
    acceptedRunId = handle.id;
    throw new Error("response lost");
  }, operation);
  assert.equal(lost.status, 503);
  assert.ok(acceptedRunId);

  const retry = await dispatchAiJob(user, projectId, "spec", async (reservationId) => {
    const handle = await tasks.trigger<typeof dispatchSmokeTask>(
      "dispatch-smoke",
      undefined,
      { idempotencyKey: reservationId, ttl: aiLimits.queueSeconds },
    );
    assert.equal(handle.id, acceptedRunId);
    return { id: handle.id };
  }, operation);
  assert.equal(retry.status, 202);
  assert.equal((await retry.json()).runId, acceptedRunId);

  let triggerCalls = 0;
  const duplicate = await dispatchAiJob(user, projectId, "spec", async () => {
    triggerCalls++;
    return { id: randomUUID() };
  }, operation);
  assert.equal(duplicate.status, 202);
  assert.equal(triggerCalls, 0);
  assert.equal((await duplicate.json()).runId, acceptedRunId);

  const hash = createHash("sha256").update(JSON.stringify(operation.payload)).digest("hex");
  const [row] = await db.select().from(aiUsage).where(eq(aiUsage.id, operation.id));
  assert.equal(row.runId, acceptedRunId);
  assert.equal(row.requestHash, hash);
});