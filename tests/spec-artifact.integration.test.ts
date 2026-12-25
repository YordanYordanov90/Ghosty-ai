import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq } from "drizzle-orm";
import { BlobNotFoundError } from "@vercel/blob";
import { projects, projectSpecs } from "../drizzle/schema";

const url = process.env.AI_TEST_DATABASE_URL;

test.after(async () => {
  if (!url) return;
  const { db } = await import("../lib/db");
  await db.$client.end();
});

test("a spec recovers the same artifact after upload or index interruption", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { recoverSpecArtifact, saveSpecArtifact } = await import("../lib/spec-artifact");
  const projectId = randomUUID(), specId = randomUUID();
  const blobs = new Map<string, string>();
  let interrupt = true;
  const storage = {
    find: async (path: string) => {
      if (!blobs.has(path)) throw new BlobNotFoundError();
      return { url: path };
    },
    write: async (path: string, markdown: string) => {
      assert.equal(blobs.has(path), false);
      blobs.set(path, markdown);
      if (interrupt) throw new Error("upload response lost");
      return { url: path };
    },
  };
  t.after(async () => {
    await db.delete(projects).where(eq(projects.id, projectId));
  });
  await db.insert(projects).values({ id: projectId, ownerId: "test-owner", name: "Spec test" });
  assert.equal(await recoverSpecArtifact(projectId, specId, storage), null);
  await assert.rejects(() => saveSpecArtifact(projectId, specId, "# Spec", storage));
  interrupt = false;
  assert.equal(await recoverSpecArtifact(projectId, specId, storage), specId);
  assert.equal(await recoverSpecArtifact(projectId, specId, storage), specId);
  assert.equal(blobs.size, 1);
  assert.equal((await db.select().from(projectSpecs).where(eq(projectSpecs.projectId, projectId))).length, 1);
});

test("each operation keeps a stable spec identity across recovery", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { recoverSpecArtifact, saveSpecArtifact } = await import("../lib/spec-artifact");
  const projectId = randomUUID();
  const operationId = randomUUID();
  const blobs = new Map<string, string>();
  const storage = {
    find: async (path: string) => {
      if (!blobs.has(path)) throw new BlobNotFoundError();
      return { url: path };
    },
    write: async (path: string, markdown: string) => {
      blobs.set(path, markdown);
      return { url: path };
    },
  };
  t.after(async () => {
    await db.delete(projectSpecs).where(eq(projectSpecs.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
  });
  await db.insert(projects).values({ id: projectId, ownerId: "test-owner", name: "Stable spec identity" });

  const expectedPath = `specs/${projectId}/${operationId}.md`;
  await saveSpecArtifact(projectId, operationId, "# Operation spec", storage);
  assert.equal(blobs.get(expectedPath), "# Operation spec");
  assert.equal(await recoverSpecArtifact(projectId, operationId, storage), operationId);
  assert.equal(await recoverSpecArtifact(projectId, operationId, storage), operationId);
  assert.equal(blobs.size, 1);
  assert.equal(
    (await db.select().from(projectSpecs).where(eq(projectSpecs.projectId, projectId))).length,
    1,
  );

  const otherOperation = randomUUID();
  await saveSpecArtifact(projectId, otherOperation, "# Other operation", storage);
  assert.equal(blobs.size, 2);
  assert.equal(
    (await db.select().from(projectSpecs).where(eq(projectSpecs.projectId, projectId))).length,
    2,
  );
});

test("spec recovery repairs a missing index after the blob upload succeeds", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { recoverSpecArtifact, saveSpecArtifact } = await import("../lib/spec-artifact");
  const projectId = randomUUID();
  const operationId = randomUUID();
  const blobs = new Map<string, string>();
  const storage = {
    find: async (path: string) => {
      if (!blobs.has(path)) throw new BlobNotFoundError();
      return { url: path };
    },
    write: async (path: string, markdown: string) => {
      blobs.set(path, markdown);
      return { url: path };
    },
  };
  t.after(async () => {
    await db.delete(projectSpecs).where(eq(projectSpecs.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
  });
  await db.insert(projects).values({ id: projectId, ownerId: "test-owner", name: "Index repair" });

  await saveSpecArtifact(projectId, operationId, "# Indexed", storage);
  await db.delete(projectSpecs).where(eq(projectSpecs.projectId, projectId));
  assert.equal((await db.select().from(projectSpecs).where(eq(projectSpecs.projectId, projectId))).length, 0);
  assert.equal(await recoverSpecArtifact(projectId, operationId, storage), operationId);
  assert.equal((await db.select().from(projectSpecs).where(eq(projectSpecs.projectId, projectId))).length, 1);
});
