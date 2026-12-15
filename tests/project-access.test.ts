import assert from "node:assert/strict"
import test from "node:test"

import { projectPermissions } from "../lib/project-permissions"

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
