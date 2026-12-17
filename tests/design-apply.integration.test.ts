import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, eq } from "drizzle-orm";
import { aiUsage, projects } from "../drizzle/schema";
import { resumeDesignApply } from "../lib/design-apply-policy";

const url = process.env.AI_TEST_DATABASE_URL;

test("design apply marker stops duplicate mutations but allows idempotent completion", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const {
    reserveAiUsage,
    claimAiUsage,
    beginDesignApply,
    confirmDesignApply,
    getDesignApplyState,
  } = await import("../lib/ai-usage");
  const user = randomUUID();
  const projectId = randomUUID();
  const operationId = randomUUID();
  const runId = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(eq(aiUsage.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.$client.end();
  });
  await db.insert(projects).values({ id: projectId, ownerId: user, name: "Design apply marker" });
  const held = await reserveAiUsage(user, projectId, "design", {
    id: operationId,
    hash: "prompt-hash",
  });
  assert.ok("reservationId" in held && held.reservationId === operationId);
  assert.equal(await claimAiUsage(operationId, projectId, "design", runId), true);

  assert.equal(resumeDesignApply(await getDesignApplyState(operationId, runId)), "ready");
  await beginDesignApply(operationId, runId);
  assert.equal(resumeDesignApply(await getDesignApplyState(operationId, runId)), "uncertain");
  await assert.rejects(() => beginDesignApply(operationId, runId), /already started/);

  // Worker retry after a partial mutation must not start a second application.
  await assert.rejects(() => getDesignApplyState(operationId, randomUUID()), /unavailable/);

  await confirmDesignApply(operationId, runId);
  assert.equal(resumeDesignApply(await getDesignApplyState(operationId, runId)), "already_applied");
  assert.equal(
    (await db.select().from(aiUsage).where(and(eq(aiUsage.id, operationId), eq(aiUsage.designApplyState, "applied")))).length,
    1,
  );
});