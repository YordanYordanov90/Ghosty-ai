import { auth, currentUser } from "@clerk/nextjs/server"
import { and, eq, isNull, sql } from "drizzle-orm"
import { cache } from "react"

import { projects, projectCollaborators } from "@/drizzle/schema"
import { withUserDb, type Transaction } from "@/lib/db-access"
import { normalizeProjectEmail, projectPermissions, verifiedPrimaryEmail, type UserIdentity } from "@/lib/project-permissions"

export const getCurrentUserIdentity = cache(
  async (): Promise<UserIdentity | null> => {
    const { userId } = await auth()
    if (!userId) return null

    const user = await currentUser()
    return { userId, primaryEmail: verifiedPrimaryEmail(user) }
  },
)

export async function withCurrentUserDb<T>(action: (tx: Transaction) => Promise<T>) {
  const identity = await getCurrentUserIdentity()
  if (!identity) throw new Error("Authentication required")
  return withUserDb(identity, action)
}

export async function getProjectAccess(projectId: string, user: UserIdentity) {
  const email = normalizeProjectEmail(user.primaryEmail)
  const [project] = await withUserDb(user, tx => tx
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
    .limit(1))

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
