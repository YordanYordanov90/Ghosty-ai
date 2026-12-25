import { and, eq, isNull, sql } from "drizzle-orm";
import { put } from "@vercel/blob";
import { projects } from "@/drizzle/schema";
import { withUserDb } from "./db-access";
import type { UserIdentity } from "./project-permissions";
import { canvasFromStorage, sameCanvasContent } from "./canvas-compare";
import { parseCanvasSnapshot } from "./canvas-snapshot-schema";
import { getLiveblocks } from "./liveblocks";

type Graph = { nodes: unknown[]; edges: unknown[] };
interface CanvasServices {
  getStorage: (projectId: string) => Promise<unknown>;
  putSnapshot: (projectId: string, content: string) => Promise<{ url: string }>;
}

const services: CanvasServices = {
  getStorage: projectId => getLiveblocks().getStorageDocument(projectId, "json"),
  putSnapshot: (projectId, content) => put(`canvas/${projectId}.json`, content, {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json",
  }),
};

export async function saveCanvasSnapshot(
  identity: UserIdentity, projectId: string, expectedRevision: number, graph: Graph, dependencies = services,
) {
  return withUserDb(identity, async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(2, hashtext(${projectId}))`);
    const [project] = await tx.select({ revision: projects.canvasRevision }).from(projects)
      .where(and(eq(projects.id, projectId), isNull(projects.deletingAt))).limit(1);
    if (!project) return { error: "missing" } as const;
    if (project.revision !== expectedRevision) return { error: "conflict" } as const;

    const storage = await dependencies.getStorage(projectId);
    const shared = canvasFromStorage(storage);
    if (!shared || !sameCanvasContent(graph, storage)) return { error: "conflict" } as const;
    if (!parseCanvasSnapshot(shared).success) return { error: "invalid" } as const;
    const serialized = JSON.stringify(shared);
    const saved = await dependencies.putSnapshot(projectId, serialized);
    const revision = project.revision + 1;
    await tx.update(projects).set({ canvasJsonPath: saved.url, canvasRevision: revision }).where(eq(projects.id, projectId));
    return { url: saved.url, revision } as const;
  });
}
