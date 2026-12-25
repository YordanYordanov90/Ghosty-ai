import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import { BlobNotFoundError, del, head } from "@vercel/blob";
import { LiveblocksError } from "@liveblocks/node";
import { aiUsage, projects, projectSpecs } from "@/drizzle/schema";
import { withOwnerDb, withWorkerDb } from "./db-access";
import { getLiveblocks } from "./liveblocks";
import { aiLimits } from "./ai-limits";
import { listProjectArtifactPaths } from "./project-artifact-paths";
import { logOperationalError } from "./operational-events";

export async function beginProjectDeletion(projectId: string, userId: string) {
  return withOwnerDb(userId, async tx => {
    // Share the project lock with AI reservations and canvas saves.
    await tx.execute(sql`select pg_advisory_xact_lock(2, hashtext(${projectId}))`);
    const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project || project.ownerId !== userId) return "forbidden" as const;
    if (!project.deletingAt) {
      await tx.update(projects).set({ deletingAt: new Date() }).where(eq(projects.id, projectId));
    }
    return "accepted" as const;
  });
}

export async function revokeProjectRoom(projectId: string) {
  try {
    await getLiveblocks().deleteRoom(projectId);
  } catch (error) {
    if (!(error instanceof LiveblocksError && error.status === 404)) throw error;
  }
}

async function deleteBlobIfPresent(path: string) {
  try {
    await head(path);
    await del(path);
  } catch (error) {
    if (!(error instanceof BlobNotFoundError)) throw error;
  }
}

export async function cleanupProject(
  projectId: string,
  services = { revokeRoom: revokeProjectRoom, deleteBlob: deleteBlobIfPresent },
) {
  return withWorkerDb(async tx => {
    const lock = await tx.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(3, hashtext(${projectId})) as locked`,
    );
    if (!lock.rows[0].locked) return "busy" as const;
    const [project] = await tx.select().from(projects)
      .where(and(eq(projects.id, projectId), isNotNull(projects.deletingAt))).limit(1);
    if (!project) return "missing" as const;

    // Disconnect existing room members. Repeated deletion is safe after a partial failure.
    await services.revokeRoom(projectId);

    // Started workers may still be saving artifacts. Keep references until they finish.
    const active = await tx.select({ id: aiUsage.id }).from(aiUsage).where(and(
      eq(aiUsage.projectId, projectId), isNotNull(aiUsage.startedAt), gt(aiUsage.activeUntil, new Date()),
    )).limit(1);
    if (active.length) return "waiting" as const;

    const specs = await tx.select({ path: projectSpecs.filePath }).from(projectSpecs)
      .where(eq(projectSpecs.projectId, projectId));
    const operations = await tx.select({ id: aiUsage.id }).from(aiUsage)
      .where(and(eq(aiUsage.projectId, projectId), eq(aiUsage.kind, "spec")));
    for (const path of listProjectArtifactPaths(project, specs, operations)) {
      await services.deleteBlob(path);
    }
    await tx.delete(projects).where(and(eq(projects.id, projectId), isNotNull(projects.deletingAt)));
    return "deleted" as const;
  });
}

export async function sweepProjectDeletions() {
  const pending = await withWorkerDb(tx => tx.select({ id: projects.id }).from(projects)
    .where(isNotNull(projects.deletingAt)));
  let failed = 0;
  let waiting = 0;
  for (const project of pending) {
    try {
      const outcome = await cleanupProject(project.id);
      if (outcome === "waiting") waiting++;
    } catch {
      failed++;
      logOperationalError("project_cleanup_failed", { projectId: project.id });
    }
  }
  // Keep usage through its accounting day and cooldown after the project is gone.
  await withWorkerDb(tx => tx.delete(aiUsage).where(and(
    sql`not exists (select 1 from ${projects} where ${projects.id} = ${aiUsage.projectId})`,
    sql`${aiUsage.reservedAt} < date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'`,
    sql`${aiUsage.reservedAt} + ${aiLimits.cooldownSeconds} * interval '1 second' <= now()`,
    sql`${aiUsage.activeUntil} <= now()`,
  )));
  return { scanned: pending.length, waiting, failed };
}
