import { and, desc, eq, isNull, ne, sql } from "drizzle-orm"

import { projectCollaborators, projects } from "@/drizzle/schema"
import { normalizeProjectEmail } from "@/lib/project-permissions"
import { withUserDb } from "@/lib/db-access"
import type { EditorProject } from "@/types/editor-project"

export interface FetchEditorProjectsParams {
  userId: string
  primaryEmail: string | null
}

/**
 * Loads owned + shared projects for the editor sidebar (server-only).
 * Shared = collaborator row for the user’s email, excluding projects they own.
 */
export async function fetchEditorProjectsData({
  userId,
  primaryEmail,
}: FetchEditorProjectsParams): Promise<{
  myProjects: EditorProject[]
  sharedProjects: EditorProject[]
}> {
  const ownedRows = await withUserDb({ userId, primaryEmail }, tx => tx
    .select()
    .from(projects)
    .where(and(eq(projects.ownerId, userId), isNull(projects.deletingAt)))
    .orderBy(desc(projects.createdAt)))

  const myProjects: EditorProject[] = ownedRows.map((p) => ({
    id: p.id,
    name: p.name,
    ownership: "owned",
  }))

  let sharedProjects: EditorProject[] = []
  const emailNorm = normalizeProjectEmail(primaryEmail)
  if (emailNorm) {
    const sharedRows = await withUserDb({ userId, primaryEmail }, tx => tx
      .select({ project: projects })
      .from(projectCollaborators)
      .innerJoin(
        projects,
        eq(projectCollaborators.projectId, projects.id),
      )
      .where(
        and(
          sql`lower(${projectCollaborators.collaboratorEmail}) = ${emailNorm}`,
          ne(projects.ownerId, userId),
          isNull(projects.deletingAt),
        ),
      )
      .orderBy(desc(projects.createdAt)))

    sharedProjects = sharedRows.map((row) => ({
      id: row.project.id,
      name: row.project.name,
      ownership: "shared",
    }))
  }

  return { myProjects, sharedProjects }
}
