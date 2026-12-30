import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq } from "drizzle-orm";
import { del, head } from "@vercel/blob";
import { projects, projectSpecs } from "../drizzle/schema";

const url = process.env.AI_TEST_DATABASE_URL;
const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
const live =
  process.env.AI_TEST_BLOB_LIVE === "1" &&
  url &&
  blobToken &&
  blobToken !== "dummy";

test("live Blob stores one private spec per operation id", { skip: !live }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { recoverSpecArtifact, saveSpecArtifact } = await import("../lib/spec-artifact");
  const projectId = randomUUID();
  const operationId = randomUUID();
  const path = `specs/${projectId}/${operationId}.md`;
  t.after(async () => {
    await db.delete(projectSpecs).where(eq(projectSpecs.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
    try {
      await del(path);
    } catch {
      /* blob may already be gone */
    }
    await db.$client.end();
  });
  await db.insert(projects).values({ id: projectId, ownerId: "live-spec-test", name: "Live blob spec" });

  assert.equal(await saveSpecArtifact(projectId, operationId, "# Live spec"), operationId);
  await head(path);
  await db.delete(projectSpecs).where(eq(projectSpecs.projectId, projectId));
  assert.equal(await recoverSpecArtifact(projectId, operationId), operationId);
  assert.equal(await recoverSpecArtifact(projectId, operationId), operationId);
});