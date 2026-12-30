import assert from "node:assert/strict"
import test from "node:test"

import { projectPermissions, verifiedPrimaryEmail } from "../lib/project-permissions"

const owner = { userId: "owner", primaryEmail: null }
const collaborator = { userId: "editor", primaryEmail: " Editor@Example.com " }
const outsider = { userId: "other", primaryEmail: "other@example.com" }
const project = { ownerId: owner.userId, collaboratorEmail: "editor@example.com" }

test("only the owner can manage a project, even without an email", () => {
  assert.deepEqual(projectPermissions(owner, project), { canView: true, canManage: true })
})

test("a matching collaborator can access the workspace but cannot manage it", () => {
  assert.deepEqual(projectPermissions(collaborator, project), { canView: true, canManage: false })
})

test("unrelated users and missing identities cannot match an invitation", () => {
  for (const primaryEmail of [outsider.primaryEmail, null, " "]) {
    assert.deepEqual(projectPermissions({ ...outsider, primaryEmail }, project), {
      canView: false, canManage: false,
    })
  }
})

test("membership ends when the collaborator row is removed", () => {
  const removed = { ...project, collaboratorEmail: null }
  assert.deepEqual(projectPermissions(collaborator, removed), { canView: false, canManage: false })
  assert.equal(projectPermissions({ ...outsider, primaryEmail: null }, removed).canView, false)
})

test("only a verified primary address unlocks an invitation", () => {
  const emailAddress = collaborator.primaryEmail
  for (const verification of [null, { status: "unverified" }, { status: "transferable" }]) {
    const primaryEmail = verifiedPrimaryEmail({ primaryEmailAddress: { emailAddress, verification } })
    assert.equal(primaryEmail, null)
    assert.equal(projectPermissions({ ...collaborator, primaryEmail }, project).canView, false)
    assert.equal(projectPermissions({ ...owner, primaryEmail }, project).canManage, true)
  }

  const primaryEmail = verifiedPrimaryEmail({
    primaryEmailAddress: { emailAddress, verification: { status: "verified" } },
  })
  assert.equal(primaryEmail, project.collaboratorEmail)
  assert.equal(projectPermissions({ ...collaborator, primaryEmail }, project).canView, true)
})

test("a verified secondary address cannot substitute for the primary address", () => {
  const invited = { emailAddress: collaborator.primaryEmail, verification: { status: "verified" } }
  const user = { primaryEmailAddress: null, emailAddresses: [invited] }
  assert.equal(verifiedPrimaryEmail(null), null)
  assert.equal(verifiedPrimaryEmail(user), null)
  const primaryEmail = verifiedPrimaryEmail({
    ...user,
    primaryEmailAddress: { ...invited, emailAddress: outsider.primaryEmail },
  })
  assert.equal(projectPermissions({ ...collaborator, primaryEmail }, project).canView, false)
})
