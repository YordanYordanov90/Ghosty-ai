import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";
import { projects, aiUsage, taskRuns } from "../drizzle/schema";

const url = process.env.AI_TEST_DATABASE_URL;

test.after(async () => {
  if (!url) return;
  const { db } = await import("../lib/db");
  await db.$client.end();
});

test("dispatch recovery reconciles worker-first runs and uncertain responses", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  process.env.AI_DAILY_DESIGNS = "20";
  process.env.AI_DAILY_SPECS = "10";
  process.env.AI_COOLDOWN_SECONDS = "0";
  const { db } = await import("../lib/db");
  const { claimAiUsage, reserveAiUsage } = await import("../lib/ai-usage");
  const { dispatchAiJob } = await import("../lib/ai-dispatch");
  const user = randomUUID();
  const workerProject = randomUUID();
  const retryProject = randomUUID();
  const retryUser = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(inArray(aiUsage.projectId, [workerProject, retryProject]));
    await db.delete(projects).where(inArray(projects.id, [workerProject, retryProject]));
  });
  await db.insert(projects).values([
    { id: workerProject, ownerId: user, name: "Worker-first recovery" },
    { id: retryProject, ownerId: retryUser, name: "Lost response recovery" },
  ]);

  const workerFirst = { id: randomUUID(), payload: { prompt: "worker records first" } };
  const workerRun = randomUUID();
  const workerHash = createHash("sha256").update(JSON.stringify(workerFirst.payload)).digest("hex");
  const held = await reserveAiUsage(user, workerProject, "spec", { id: workerFirst.id, hash: workerHash });
  assert.ok("reservationId" in held && held.reservationId);
  assert.equal(await claimAiUsage(held.reservationId, workerProject, "spec", workerRun), true);
  let triggerCalls = 0;
  const reconciled = await dispatchAiJob(user, workerProject, "spec", async () => {
    triggerCalls++;
    return { id: randomUUID() };
  }, workerFirst);
  assert.equal(reconciled.status, 202);
  assert.equal(triggerCalls, 0);
  assert.equal((await reconciled.json()).runId, workerRun);
  assert.equal((await db.select().from(taskRuns).where(eq(taskRuns.runId, workerRun))).length, 1);

  const operation = { id: randomUUID(), payload: { prompt: "lost then duplicate" } };
  const recoveredRun = randomUUID();
  const lost = await dispatchAiJob(retryUser, retryProject, "design", async () => {
    throw new Error("response lost");
  }, operation);
  assert.equal(lost.status, 503);
  assert.equal((await lost.json()).code, "dispatch_uncertain");
  const retry = await dispatchAiJob(retryUser, retryProject, "design", async () => ({ id: recoveredRun }), operation);
  assert.equal(retry.status, 202);
  const duplicate = await dispatchAiJob(retryUser, retryProject, "design", async () => assert.fail("already tracked"), operation);
  assert.equal((await duplicate.json()).runId, recoveredRun);
  const [row] = await db.select().from(aiUsage).where(eq(aiUsage.id, operation.id));
  assert.equal(row.runId, recoveredRun);
});

test("dispatch recovery rejects definite trigger failures only before acceptance", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  process.env.AI_DAILY_DESIGNS = "20";
  process.env.AI_DAILY_SPECS = "10";
  process.env.AI_COOLDOWN_SECONDS = "0";
  const { db } = await import("../lib/db");
  const { reserveAiUsage } = await import("../lib/ai-usage");
  const { dispatchAiJob } = await import("../lib/ai-dispatch");
  const user = randomUUID();
  const projectId = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(inArray(aiUsage.projectId, [projectId]));
    await db.delete(projects).where(eq(projects.id, projectId));
  });
  await db.insert(projects).values({ id: projectId, ownerId: user, name: "Dispatch rejection" });

  const operation = { id: randomUUID(), payload: { prompt: "uncertain retry" } };
  await dispatchAiJob(user, projectId, "design", async () => {
    throw new Error("network loss");
  }, operation);
  const rejectedRetry = await dispatchAiJob(user, projectId, "design", async () => {
    throw Object.assign(new Error("rejected"), { statusCode: 403 });
  }, operation);
  assert.equal((await rejectedRetry.json()).code, "dispatch_uncertain");
  const hash = createHash("sha256").update(JSON.stringify(operation.payload)).digest("hex");
  const pending = await reserveAiUsage(user, projectId, "design", { id: operation.id, hash });
  assert.ok("runId" in pending && pending.runId === null);
});