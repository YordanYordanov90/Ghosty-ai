import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { get } from "@vercel/blob";

import { projects } from "@/drizzle/schema";
import { saveCanvasSnapshot } from "@/lib/canvas-save";
import { MAX_CANVAS_BYTES, parseCanvasSnapshot } from "@/lib/canvas-snapshot-schema";
import { getCurrentUserIdentity, hasProjectAccess, withCurrentUserDb } from "@/lib/project-access";
import { jsonError, jsonOk, NO_STORE_HEADERS, devDetail } from "@/lib/api-response";
import { logOperationalError, logOperationalEvent } from "@/lib/operational-events";

export const runtime = "nodejs";

const projectIdSchema = z.string().uuid();

// Zod: validate body is strictly { nodes: unknown[], edges: unknown[] }
const canvasBodySchema = z
  .object({
    nodes: z.array(z.unknown()),
    edges: z.array(z.unknown()),
  })
  .strict();
const saveBodySchema = canvasBodySchema.extend({ expectedRevision: z.number().int().nonnegative() });

function unauthorized() {
  return jsonError({ status: 401, error: "Unauthorized", code: "unauthorized" });
}

function forbidden() {
  return jsonError({ status: 403, error: "Forbidden", code: "forbidden" });
}

function blobUnavailable() {
  return jsonError({
    status: 503,
    error: "Blob storage unavailable",
    code: "blob_unavailable",
  });
}

// PUT /api/projects/[projectId]/canvas
// Uploads canvas JSON to Vercel Blob and stores the URL on the project record.
export async function PUT(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { userId } = await auth();
  if (!userId) return unauthorized();

  const { projectId: rawId } = await context.params;
  const idResult = projectIdSchema.safeParse(rawId);
  if (!idResult.success) {
    return jsonError({
      status: 400,
      error: "Invalid project id",
      code: "invalid_project_id",
    });
  }
  const projectId = idResult.data;

  const accessible = await hasProjectAccess(projectId);
  if (!accessible) return forbidden();

  let body: unknown;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_CANVAS_BYTES) {
      return jsonError({ status: 413, code: "canvas_too_large", error: "Canvas exceeds the size limit." });
    }
    body = JSON.parse(text);
  } catch {
    return jsonError({
      status: 400,
      error: "Invalid request body",
      code: "invalid_body",
    });
  }

  const parsed = saveBodySchema.safeParse(body);
  if (!parsed.success) {
    return jsonError({
      status: 400,
      error: "Body must contain a nodes array and an edges array",
      code: "invalid_body",
    });
  }

  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return blobUnavailable();

    const identity = await getCurrentUserIdentity();
    if (!identity) return unauthorized();
    const blob = await saveCanvasSnapshot(identity, projectId, parsed.data.expectedRevision, {
      nodes: parsed.data.nodes, edges: parsed.data.edges,
    });
    if ("error" in blob) {
      if (blob.error === "missing") return forbidden();
      if (blob.error === "invalid") {
        logOperationalEvent("canvas_snapshot_invalid", { projectId, phase: "save" });
        return jsonError({ status: 400, code: "canvas_invalid", error: "Canvas snapshot is invalid." });
      }
      return jsonError({ status: 409, code: "canvas_conflict", error: "Canvas changed. Retry with the latest shared state." });
    }

    return jsonOk(blob, { headers: NO_STORE_HEADERS });
  } catch (error) {
    logOperationalError("canvas_snapshot_save_failed", { projectId });
    return jsonError({
      status: 500,
      error: "Canvas save failed",
      code: "canvas_save_failed",
      detail: devDetail(error) ?? "Unable to persist canvas JSON",
    });
  }
}

// GET /api/projects/[projectId]/canvas
// Reads canvas_json_path from Drizzle, fetches the private blob, and returns JSON.
export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { userId } = await auth();
  if (!userId) return unauthorized();

  const { projectId: rawId } = await context.params;
  const idResult = projectIdSchema.safeParse(rawId);
  if (!idResult.success) {
    return jsonError({
      status: 400,
      error: "Invalid project id",
      code: "invalid_project_id",
    });
  }
  const projectId = idResult.data;

  const accessible = await hasProjectAccess(projectId);
  if (!accessible) return forbidden();

  const [project] = await withCurrentUserDb(tx => tx
    .select({ canvasJsonPath: projects.canvasJsonPath, revision: projects.canvasRevision })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1));

  if (!project) {
    return jsonError({ status: 404, error: "Not found", code: "not_found" });
  }

  if (new URL(request.url).searchParams.get("metadata") === "1") {
    return jsonOk({ revision: project.revision }, { headers: NO_STORE_HEADERS });
  }

  // No canvas saved yet — return an empty canvas
  if (!project.canvasJsonPath) {
    return jsonOk({ nodes: [], edges: [], revision: project.revision }, { headers: NO_STORE_HEADERS });
  }

  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return blobUnavailable();
    }

    // Use the SDK's get() so auth headers are sent automatically for private blobs.
    const result = await get(project.canvasJsonPath, { access: "private" });

    if (!result || result.statusCode !== 200 || !result.stream) {
      return blobUnavailable();
    }

    // ReadableStream → text → JSON (works in Node.js 18+ and Next.js edge/nodejs)
    const text = await new Response(result.stream).text();
    const parsed = parseCanvasSnapshot(JSON.parse(text));
    if (!parsed.success) {
      logOperationalEvent("canvas_snapshot_invalid", { projectId, phase: "load" });
      return jsonError({
        status: 503,
        code: "canvas_invalid",
        error: "Saved canvas is unavailable.",
      });
    }
    return jsonOk({ ...parsed.data, revision: project.revision }, { headers: NO_STORE_HEADERS });
  } catch {
    return blobUnavailable();
  }
}
