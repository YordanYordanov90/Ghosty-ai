import { and, eq, isNull, sql } from "drizzle-orm";
import { BlobNotFoundError, head, put } from "@vercel/blob";
import { projects, projectSpecs } from "@/drizzle/schema";
import { db } from "./db";

function specPath(projectId: string, specId: string) {
  return `specs/${projectId}/${specId}.md`;
}

interface SpecStorage {
  find: (path: string) => Promise<{ url: string }>;
  write: (path: string, markdown: string) => Promise<{ url: string }>;
}
const storage: SpecStorage = {
  find: path => head(path),
  write: (path, markdown) => put(path, markdown, {
    access: "private", addRandomSuffix: false, allowOverwrite: false, contentType: "text/markdown; charset=utf-8",
  }),
};

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function withActiveProject<T>(projectId: string, action: (tx: Transaction) => Promise<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(2, hashtext(${projectId}))`);
    const [project] = await tx.select({ id: projects.id }).from(projects)
      .where(and(eq(projects.id, projectId), isNull(projects.deletingAt))).limit(1);
    if (!project) throw new Error("Project unavailable");
    return action(tx);
  });
}

// Recover the same file if a previous attempt uploaded it before the index write.
export async function recoverSpecArtifact(projectId: string, specId: string, blobs = storage) {
  return withActiveProject(projectId, async tx => {
    const [existing] = await tx.select().from(projectSpecs)
      .where(and(eq(projectSpecs.id, specId), eq(projectSpecs.projectId, projectId))).limit(1);
    if (existing) return existing.id;

    let blob;
    try {
      blob = await blobs.find(specPath(projectId, specId));
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
    await tx.insert(projectSpecs).values({ id: specId, projectId, filePath: blob.url }).onConflictDoNothing();
    const [saved] = await tx.select({ id: projectSpecs.id }).from(projectSpecs)
      .where(and(eq(projectSpecs.id, specId), eq(projectSpecs.projectId, projectId))).limit(1);
    if (!saved) throw new Error("Spec index could not be recovered");
    return saved.id;
  });
}

export async function saveSpecArtifact(projectId: string, specId: string, markdown: string, blobs = storage) {
  return withActiveProject(projectId, async tx => {
    const blob = await blobs.write(specPath(projectId, specId), markdown);
    await tx.insert(projectSpecs).values({ id: specId, projectId, filePath: blob.url }).onConflictDoNothing();
    return specId;
  });
}
