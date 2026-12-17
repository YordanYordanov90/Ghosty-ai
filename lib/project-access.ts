import { auth, currentUser } from "@clerk/nextjs/server"
import { and, eq, isNull, sql } from "drizzle-orm"
import { cache } from "react"

import { projects, projectCollaborators } from "@/drizzle/schema"
import { db } from "@/lib/db"
import { normalizeProjectEmail, projectPermissions, type UserIdentity } from "@/lib/project-permissions"

export const getCurrentUserIdentity = cache(
  async (): Promise<UserIdentity | null> => {
    const { userId } = await auth()
    if (!userId) return null

    const user = await currentUser()
    const primaryEmail =
      user?.primaryEmailAddress?.emailAddress ??
      user?.emailAddresses?.[0]?.emailAddress ??
      null

    return { userId, primaryEmail }
  },
)

export async function getProjectAccess(projectId: string, user: UserIdentity) {
  const email = normalizeProjectEmail(user.primaryEmail)
  const [project] = await db
    .select({
      ownerId: projects.ownerId,
      canvasJsonPath: projects.canvasJsonPath,
      collaboratorEmail: projectCollaborators.collaboratorEmail,
    })
    .from(projects)
    .leftJoin(
      projectCollaborators,
      and(
        eq(projectCollaborators.projectId, projects.id),
        sql`lower(${projectCollaborators.collaboratorEmail}) = ${email}`,
      ),
    )
    .where(and(eq(projects.id, projectId), isNull(projects.deletingAt)))
    .limit(1)

  if (!project) return null
  return { project, ...projectPermissions(user, project) }
}

// Owner-only operations need only the authenticated Clerk ID.
export function getOwnerAccess(projectId: string, userId: string) {
  return getProjectAccess(projectId, { userId, primaryEmail: null })
}

export const hasProjectAccess = cache(
  async (projectId: string): Promise<boolean> => {
    const user = await getCurrentUserIdentity()
    if (!user) return false
    const access = await getProjectAccess(projectId, user)
    return access?.canView ?? false
  },
)
