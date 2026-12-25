import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, eq } from "drizzle-orm";
import { aiUsage, projects, projectSpecs } from "../drizzle/schema";

const url = process.env.AI_TEST_DATABASE_URL;

test.after(async () => {
  if (!url) return;
  const { db } = await import("../lib/db");
  await db.$client.end();
});

const noopCleanup = {
  revokeRoom: async () => {},
  deleteBlob: async () => {},
};

test("deletion revokes access and retains references until cleanup succeeds", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { beginProjectDeletion, cleanupProject } = await import("../lib/project-deletion");
  const { reserveAiUsage } = await import("../lib/ai-usage");
  const projectId = randomUUID();
  const ownerId = randomUUID();
  const specId = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(eq(aiUsage.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
  });
  await db.insert(projects).values({ id: projectId, ownerId, name: "Deletion test", canvasJsonPath: "canvas-test" });
  await db.insert(projectSpecs).values({ id: specId, projectId, filePath: "spec-test" });
  assert.equal(await beginProjectDeletion(projectId, randomUUID()), "forbidden");
  assert.equal(await beginProjectDeletion(projectId, ownerId), "accepted");
  assert.equal(await beginProjectDeletion(projectId, ownerId), "accepted");
  assert.ok("unavailable" in await reserveAiUsage(ownerId, projectId, "design"));

  const deletedPaths: string[] = [];
  const services = {
    revokeRoom: async () => {},
    deleteBlob: async (path: string) => {
      deletedPaths.push(path);
      if (path === "spec-test") throw new Error("storage unavailable");
    },
  };
  await assert.rejects(() => cleanupProject(projectId, services));
  assert.equal((await db.select().from(projectSpecs).where(eq(projectSpecs.projectId, projectId))).length, 1);
  assert.equal((await db.select().from(projects).where(eq(projects.id, projectId))).length, 1);
  assert.ok(deletedPaths.includes("canvas-test"));
  assert.ok(deletedPaths.includes(`canvas/${projectId}.json`));

  assert.equal(await cleanupProject(projectId, noopCleanup), "deleted");
  assert.equal(await cleanupProject(projectId, services), "missing");
});

test("cleanup waits for active workers before removing artifact references", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { beginProjectDeletion, cleanupProject } = await import("../lib/project-deletion");
  const projectId = randomUUID();
  const ownerId = randomUUID();
  const operationId = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(eq(aiUsage.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
  });
  await db.insert(projects).values({ id: projectId, ownerId, name: "Active worker deletion" });
  assert.equal(await beginProjectDeletion(projectId, ownerId), "accepted");
  const future = new Date(Date.now() + 60_000);
  await db.insert(aiUsage).values({
    id: operationId,
    userId: ownerId,
    projectId,
    kind: "spec",
    status: "running",
    startedAt: new Date(),
    reservedAt: new Date(),
    activeUntil: future,
  });
  assert.equal(await cleanupProject(projectId, noopCleanup), "waiting");
  assert.equal((await db.select().from(projects).where(eq(projects.id, projectId))).length, 1);

  await db.update(aiUsage).set({ activeUntil: new Date(Date.now() - 1000) }).where(eq(aiUsage.id, operationId));
  const deleted: string[] = [];
  assert.equal(await cleanupProject(projectId, {
    ...noopCleanup,
    deleteBlob: async (path: string) => { deleted.push(path); },
  }), "deleted");
  assert.ok(deleted.includes(`specs/${projectId}/${operationId}.md`));
});

test("sweep retries pending deletions and prunes expired usage for deleted projects", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { beginProjectDeletion, cleanupProject, sweepProjectDeletions } = await import("../lib/project-deletion");
  const projectId = randomUUID();
  const ownerId = randomUUID();
  const retainedId = randomUUID();
  const expiredId = randomUUID();
  t.after(async () => {
    await db.delete(aiUsage).where(eq(aiUsage.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
  });
  await db.insert(projects).values({ id: projectId, ownerId, name: "Sweep deletion test" });
  await db.insert(aiUsage).values({
    id: retainedId,
    userId: ownerId,
    projectId,
    kind: "design",
    status: "completed",
    reservedAt: new Date(),
    activeUntil: new Date(Date.now() - 1000),
  });
  const expiredDay = new Date();
  expiredDay.setUTCDate(expiredDay.getUTCDate() - 2);
  expiredDay.setUTCHours(12, 0, 0, 0);
  await db.insert(aiUsage).values({
    id: expiredId,
    userId: ownerId,
    projectId,
    kind: "design",
    status: "completed",
    reservedAt: expiredDay,
    activeUntil: new Date(Date.now() - 3_600_000),
  });
  assert.equal(await beginProjectDeletion(projectId, ownerId), "accepted");

  let attempts = 0;
  await assert.rejects(() => cleanupProject(projectId, {
    ...noopCleanup,
    deleteBlob: async () => {
      attempts += 1;
      throw new Error("blob offline");
    },
  }));
  assert.equal(attempts, 1);
  assert.equal((await db.select().from(projects).where(eq(projects.id, projectId))).length, 1);

  attempts = 0;
  const sweep = await sweepProjectDeletions();
  assert.equal(sweep.scanned >= 1, true);
  assert.equal(sweep.failed, 1);
  assert.equal((await db.select().from(projects).where(eq(projects.id, projectId))).length, 1);

  assert.equal(await cleanupProject(projectId, noopCleanup), "deleted");
  assert.equal((await db.select().from(projects).where(eq(projects.id, projectId))).length, 0);
  assert.equal(
    (await db.select().from(aiUsage).where(and(eq(aiUsage.projectId, projectId), eq(aiUsage.id, retainedId)))).length,
    1,
  );

  await sweepProjectDeletions();
  assert.equal(
    (await db.select().from(aiUsage).where(and(eq(aiUsage.projectId, projectId), eq(aiUsage.id, expiredId)))).length,
    0,
  );
  assert.equal(
    (await db.select().from(aiUsage).where(and(eq(aiUsage.projectId, projectId), eq(aiUsage.id, retainedId)))).length,
    1,
  );
});