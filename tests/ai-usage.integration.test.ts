import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray, sql } from "drizzle-orm";
import { projects, aiUsage, taskRuns } from "../drizzle/schema";

// Use only a separately configured, migrated, disposable PostgreSQL database.
const url = process.env.AI_TEST_DATABASE_URL;

test("PostgreSQL serializes reservations and releases capacity safely", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  process.env.AI_DAILY_DESIGNS = "1";
  process.env.AI_DAILY_SPECS = "10";
  process.env.AI_COOLDOWN_SECONDS = "10";
  const { db } = await import("../lib/db");
  const { reserveAiUsage, claimAiUsage, releaseAiUsage, beginDesignApply, confirmDesignApply, getDesignApplyState } = await import("../lib/ai-usage");
  const { dispatchAiJob } = await import("../lib/ai-dispatch");
  const user = randomUUID();
  const other = randomUUID();
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  t.after(async () => {
    await db.delete(aiUsage).where(inArray(aiUsage.projectId, [a, b, c]));
    await db.delete(projects).where(inArray(projects.id, [a, b, c]));
    await db.$client.end();
  });
  await db.insert(projects).values([a, b, c].map(id => ({ id, ownerId: user, name: "Usage test" })));

  for (const [secondUser, secondProject] of [[user, b], [other, a]]) {
    const results = await Promise.all([
      reserveAiUsage(user, a, "design"),
      reserveAiUsage(secondUser, secondProject, "spec"),
    ]);
    const accepted = results.filter(r => !r.denial);
    assert.equal(accepted.length, 1);
    assert.equal(results.find(r => r.denial)?.denial?.status, 409);
    assert.ok(accepted[0].reservationId);
    await releaseAiUsage(accepted[0].reservationId);
  }

  const failed = await dispatchAiJob(user, a, "design", async () => { throw new Error("offline"); });
  assert.equal(failed.status, 503);
  const queued = await reserveAiUsage(user, a, "design");
  assert.ok(queued.reservationId);
  const id = queued.reservationId;
  const run = randomUUID();
  assert.equal(await claimAiUsage(id, b, "design", run), false);
  assert.equal(await claimAiUsage(id, a, "spec", run), false);
  assert.equal(await claimAiUsage(id, a, "design", run), true);
  assert.equal(await claimAiUsage(id, a, "design", run), true);
  assert.equal(await getDesignApplyState(id, run), null);
  await beginDesignApply(id, run);
  assert.equal(await getDesignApplyState(id, run), "applying");
  await assert.rejects(() => beginDesignApply(id, run));
  await confirmDesignApply(id, run);
  assert.equal(await getDesignApplyState(id, run), "applied");
  assert.equal(await claimAiUsage(id, a, "design", randomUUID()), false);
  await releaseAiUsage(id);
  assert.equal((await reserveAiUsage(other, a, "spec")).denial?.status, 409);
  await releaseAiUsage(id, run);
  assert.equal((await reserveAiUsage(user, b, "spec")).denial?.code, "ai_cooldown");
  const denied = await dispatchAiJob(user, b, "design", async () => assert.fail("must not dispatch"));
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers.get("Retry-After")) > 0);

  const abandoned = await reserveAiUsage(other, a, "spec");
  assert.ok(abandoned.reservationId);
  await db.update(aiUsage).set({ activeUntil: sql`now() - interval '1 minute'` })
    .where(eq(aiUsage.id, abandoned.reservationId));
  assert.equal(await claimAiUsage(abandoned.reservationId, a, "spec", randomUUID()), false);
  const newRun = randomUUID();
  const accepted = await dispatchAiJob(other, a, "spec", async reservationId => {
    assert.equal(await claimAiUsage(reservationId, a, "spec", newRun), true);
    return { id: newRun };
  });
  assert.equal(accepted.status, 202);
  assert.deepEqual(await accepted.json(), { runId: newRun, remaining: 9, cooldownSeconds: 10 });
  const rejectedUser = randomUUID();
  const rejected = await dispatchAiJob(rejectedUser, c, "design", async () => {
    throw Object.assign(new Error("rejected"), { statusCode: 400 });
  }, { id: randomUUID(), payload: { prompt: "rejected" } });
  assert.equal((await rejected.json()).code, "trigger_rejected");
  assert.ok((await reserveAiUsage(rejectedUser, c, "design")).reservationId);

  const operation = { id: randomUUID(), payload: { prompt: "test" } };
  const requester = randomUUID();
  const recoveredRun = randomUUID();
  const first = await dispatchAiJob(requester, b, "design", async () => {
    throw new Error("response lost");
  }, operation);
  assert.equal(first.status, 503);
  const rejectedRetry = await dispatchAiJob(requester, b, "design", async () => {
    throw Object.assign(new Error("rejected"), { statusCode: 400 });
  }, operation);
  assert.equal((await rejectedRetry.json()).code, "dispatch_uncertain");
  const retry = await dispatchAiJob(requester, b, "design", async () => ({ id: recoveredRun }), operation);
  assert.equal(retry.status, 202);
  const duplicate = await dispatchAiJob(requester, b, "design", async () => assert.fail("already recorded"), operation);
  assert.equal((await duplicate.json()).runId, recoveredRun);
  const conflict = await dispatchAiJob(requester, b, "design", async () => assert.fail("conflicting payload"), {
    ...operation, payload: { prompt: "changed" },
  });
  assert.equal(conflict.status, 409);

  // Force the run-record insert to fail after dispatch through its project FK.
  const project = randomUUID(), recorder = randomUUID(), recordedRun = randomUUID();
  const interrupted = { id: randomUUID(), payload: { prompt: "recording" } };
  await db.insert(projects).values({ id: project, ownerId: recorder, name: "Recording test" });
  try {
    let reservation: string | undefined;
    const untracked = await dispatchAiJob(recorder, project, "spec", async id => {
      reservation = id;
      await db.delete(projects).where(eq(projects.id, project));
      return { id: recordedRun };
    }, interrupted);
    assert.equal((await untracked.json()).code, "tracking_failed");
    const [pending] = await db.select().from(aiUsage).where(eq(aiUsage.id, interrupted.id));
    assert.equal(pending.runId, null);
    await db.insert(projects).values({ id: project, ownerId: recorder, name: "Recording test" });
    const repaired = await dispatchAiJob(recorder, project, "spec", async id => {
      assert.equal(id, reservation);
      return { id: recordedRun };
    }, interrupted);
    assert.equal((await repaired.json()).runId, recordedRun);
    assert.equal((await db.select().from(taskRuns).where(eq(taskRuns.runId, recordedRun))).length, 1);
  } finally {
    await db.delete(aiUsage).where(eq(aiUsage.projectId, project));
    await db.delete(projects).where(eq(projects.id, project));
  }

});
