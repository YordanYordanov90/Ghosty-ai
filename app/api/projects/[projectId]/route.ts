import { auth } from "@clerk/nextjs/server"
import { eq } from "drizzle-orm"
import { z } from "zod"
import { tasks } from "@trigger.dev/sdk"

import { projects } from "@/drizzle/schema"
import { beginProjectDeletion, revokeProjectRoom } from "@/lib/project-deletion"
import type { cleanupProjectTask } from "@/trigger/project-cleanup"
import { getOwnerAccess } from "@/lib/project-access"
import { db } from "@/lib/db"
import { jsonError, jsonOk, NO_STORE_HEADERS } from "@/lib/api-response"
import { logOperationalError } from "@/lib/operational-events"

export const runtime = "nodejs"

const projectIdParamSchema = z.uuid()

const patchBodySchema = z.object({
  name: z.string().max(2000),
})

function unauthorized() {
  return jsonError({ status: 401, error: "Unauthorized", code: "unauthorized" })
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { userId } = await auth()
  if (!userId) return unauthorized()

  const { projectId: rawProjectId } = await context.params
  const idResult = projectIdParamSchema.safeParse(rawProjectId)
  if (!idResult.success) {
    return jsonError({
      status: 400,
      error: "Invalid project id",
      code: "invalid_project_id",
    })
  }
  const projectId = idResult.data

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError({ status: 400, error: "Invalid body", code: "invalid_body" })
  }

  const parsed = patchBodySchema.safeParse(body)
  if (!parsed.success) {
    return jsonError({ status: 400, error: "Invalid body", code: "invalid_body" })
  }

  const trimmedName = parsed.data.name.trim()
  if (trimmedName.length === 0) {
    return jsonError({
      status: 400,
      error: "Name cannot be empty",
      code: "invalid_name",
    })
  }

  const access = await getOwnerAccess(projectId, userId)
  if (!access) {
    return jsonError({ status: 404, error: "Not found", code: "not_found" })
  }
  if (!access.canManage) {
    return jsonError({ status: 403, error: "Forbidden", code: "forbidden" })
  }

  const [updated] = await db
    .update(projects)
    .set({ name: trimmedName })
    .where(eq(projects.id, projectId))
    .returning()

  return jsonOk({ project: updated }, { headers: NO_STORE_HEADERS })
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { userId } = await auth()
  if (!userId) return unauthorized()

  const { projectId: rawProjectId } = await context.params
  const idResult = projectIdParamSchema.safeParse(rawProjectId)
  if (!idResult.success) {
    return jsonError({
      status: 400,
      error: "Invalid project id",
      code: "invalid_project_id",
    })
  }
  const projectId = idResult.data

  const result = await beginProjectDeletion(projectId, userId)
  if (result === "missing") return jsonError({ status: 404, error: "Not found", code: "not_found" })
  if (result === "forbidden") return jsonError({ status: 403, error: "Forbidden", code: "forbidden" })

  // Disconnect existing room members promptly. The sweep retries service failures.
  try {
    await revokeProjectRoom(projectId)
  } catch {
    logOperationalError("project_cleanup_dispatch_failed", { projectId, phase: "revoke_room" })
  }
  try {
    await tasks.trigger<typeof cleanupProjectTask>("cleanup-project", { projectId })
  } catch {
    logOperationalError("project_cleanup_dispatch_failed", { projectId, phase: "trigger" })
  }
  return new Response(null, { status: 202 })
}
