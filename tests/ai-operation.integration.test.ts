import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, sql } from "drizzle-orm";
import { aiUsage, projects } from "../drizzle/schema";

const url = process.env.AI_TEST_DATABASE_URL;

test("loadAiOperationRow exposes pending, active and expired operations", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { loadAiOperationRow } = await import("../lib/ai-operation");
  const user = randomUUID();
  const projectId = randomUUID();
  const pendingId = randomUUID();
  const activeId = randomUUID();
  const expiredId = randomUUID();
  const runId = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(eq(aiUsage.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.$client.end();
  });
  await db.insert(projects).values({ id: projectId, ownerId: user, name: "Operation recovery" });
  const now = Date.now();
  await db.insert(aiUsage).values([
    {
      id: pendingId,
      userId: user,
      projectId,
      kind: "spec",
      reservedAt: new Date(now),
      activeUntil: new Date(now + 300_000),
    },
    {
      id: activeId,
      userId: user,
      projectId,
      kind: "design",
      runId,
      status: "running",
      reservedAt: new Date(now),
      activeUntil: new Date(now + 300_000),
      startedAt: new Date(now),
    },
    {
      id: expiredId,
      userId: user,
      projectId,
      kind: "design",
      reservedAt: new Date(now - 600_000),
      activeUntil: new Date(now - 60_000),
    },
  ]);

  const pending = await loadAiOperationRow(pendingId, user);
  assert.ok(pending);
  assert.equal(pending.runId, null);
  assert.equal(pending.expired, false);

  const active = await loadAiOperationRow(activeId, user);
  assert.equal(active?.runId, runId);
  assert.equal(active?.expired, false);

  const expired = await loadAiOperationRow(expiredId, user);
  assert.equal(expired?.expired, true);

  assert.equal(await loadAiOperationRow(expiredId, randomUUID()), null);

  await db.update(aiUsage).set({ activeUntil: sql`now() - interval '1 minute'` })
    .where(eq(aiUsage.id, pendingId));
  const timedOut = await loadAiOperationRow(pendingId, user);
  assert.equal(timedOut?.expired, true);
  assert.equal(timedOut?.runId, null);
});