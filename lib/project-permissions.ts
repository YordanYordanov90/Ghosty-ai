export interface UserIdentity {
  userId: string
  primaryEmail: string | null
}

export function normalizeProjectEmail(email: string | null) {
  return email?.trim().toLowerCase() || null
}

export function verifiedPrimaryEmail(user: {
  primaryEmailAddress: {
    emailAddress: string
    verification: { status: string } | null
  } | null
} | null) {
  const primary = user?.primaryEmailAddress
  return primary?.verification?.status === "verified"
    ? normalizeProjectEmail(primary.emailAddress)
    : null
}

export function projectPermissions(
  user: UserIdentity,
  project: { ownerId: string; collaboratorEmail: string | null },
) {
  const canManage = user.userId === project.ownerId
  const email = normalizeProjectEmail(user.primaryEmail)
  const isCollaborator = email !== null && email === normalizeProjectEmail(project.collaboratorEmail)
  return { canView: canManage || isCollaborator, canManage }
}
