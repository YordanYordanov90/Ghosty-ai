import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { inArray, sql } from "drizzle-orm"
import { Pool } from "pg"
import { aiUsage, projects, projectCollaborators, projectSpecs, taskRuns } from "../drizzle/schema"

const url = process.env.AI_TEST_DATABASE_URL

test("RLS isolates unfiltered queries and resets identity on a reused connection", { skip: !url }, async t => {
  // One connection guarantees that every transaction reuses the same session.
  process.env.DATABASE_URL = url
  globalThis.ghostyDbPool = new Pool({ connectionString: url, max: 1 })
  const { db } = await import("../lib/db")
  const { withUserDb, withOwnerDb, withWorkerDb } = await import("../lib/db-access")
  const owner = { userId: randomUUID(), primaryEmail: null }
  const editor = { userId: randomUUID(), primaryEmail: randomUUID() + "@example.com" }
  const outsider = { userId: randomUUID(), primaryEmail: null }
  const a = randomUUID(), b = randomUUID()
  t.after(async () => {
    try {
      await db.delete(aiUsage).where(inArray(aiUsage.projectId, [a, b]))
      await db.delete(projects).where(inArray(projects.id, [a, b]))
    } finally {
      await db.$client.end()
    }
  })
  await db.insert(projects).values([
    { id: a, ownerId: owner.userId, name: "A" },
    { id: b, ownerId: outsider.userId, name: "B" },
  ])
  await db.insert(projectCollaborators).values({ projectId: a, collaboratorEmail: editor.primaryEmail })
  for (const projectId of [a, b]) {
    await db.insert(projectSpecs).values({ projectId, filePath: projectId })
    for (const { userId } of [owner, editor]) {
      const runId = randomUUID()
      await db.insert(taskRuns).values({ projectId, ownerId: userId, runId })
      await db.insert(aiUsage).values({
        userId, projectId, runId, kind: "spec", reservedAt: new Date(), activeUntil: new Date(),
      })
    }
  }

  // Check Drizzle's actual INSERT ... RETURNING shape without retaining a third project.
  await assert.rejects(withUserDb(owner, async tx => {
    const [created] = await tx.insert(projects).values({ ownerId: owner.userId, name: "New" }).returning()
    assert.equal(created.ownerId, owner.userId)
    throw new Error("creation checked")
  }), /creation checked/)

  async function checkReset() {
    await db.transaction(async tx => {
      const state = await tx.execute(sql`select current_user = session_user as restored,
        nullif(current_setting('ghosty.user_id', true), '') as uid,
        nullif(current_setting('ghosty.email', true), '') as email`)
      assert.deepEqual(state.rows, [{ restored: true, uid: null, email: null }])
      await tx.execute(sql`set local role ghosty_web`)
      for (const table of [projects, projectCollaborators, projectSpecs, taskRuns, aiUsage]) {
        assert.deepEqual((await tx.execute(sql`select 1 from ${table}`)).rows, [])
      }
    })
  }
  for (const identity of [owner, editor]) {
    await withUserDb(identity, async tx => {
      assert.deepEqual(await tx.select({ id: projects.id }).from(projects), [{ id: a }])
      assert.deepEqual(await tx.select({ id: projectSpecs.projectId }).from(projectSpecs), [{ id: a }])
      assert.deepEqual(await tx.select({ id: projectCollaborators.projectId }).from(projectCollaborators), [{ id: a }])
      assert.deepEqual(await tx.select({ id: taskRuns.projectId, user: taskRuns.ownerId }).from(taskRuns),
        [{ id: a, user: identity.userId }])
      assert.deepEqual(await tx.select({ id: aiUsage.projectId, user: aiUsage.userId }).from(aiUsage),
        [{ id: a, user: identity.userId }])
    })
    await checkReset()
  }
  await assert.rejects(withUserDb(editor, async () => { throw new Error("rollback") }), /rollback/)
  await checkReset()
  await withUserDb(outsider, async tx => {
    assert.deepEqual(await tx.select({ id: projects.id }).from(projects), [{ id: b }])
  })
  await withUserDb(editor, async tx => {
    assert.deepEqual(await tx.update(projects).set({ canvasRevision: 1 })
      .where(inArray(projects.id, [a, b])).returning({ id: projects.id }), [{ id: a }])
    assert.deepEqual(await tx.delete(projectCollaborators)
      .where(inArray(projectCollaborators.projectId, [a, b])).returning(), [])
  })
  await withOwnerDb(editor.userId, async tx => {
    assert.deepEqual(await tx.update(projects).set({ name: "Forbidden" })
      .where(inArray(projects.id, [a, b])).returning(), [])
  })
  const forbidden = [
    sql`update projects set name = 'forbidden' where id = ${a}`,
    sql`update projects set owner_id = ${editor.userId} where id = ${a}`,
    sql`insert into projects(owner_id, name) values (${owner.userId}, 'forged')`,
    sql`insert into project_collaborators(project_id, collaborator_email) values (${b}, ${editor.primaryEmail})`,
    sql`delete from projects where id = ${a}`,
    sql`delete from ai_usage where project_id = ${a}`,
  ]
  for (const query of forbidden) {
    await assert.rejects(withUserDb(editor, tx => tx.execute(query)), (error: unknown) => {
      assert.ok(error instanceof Error && error.cause instanceof Error)
      assert.equal("code" in error.cause && error.cause.code, "42501")
      return true
    })
  }
  await withWorkerDb(async tx => {
    assert.deepEqual(await tx.delete(projects).where(inArray(projects.id, [a, b])).returning(), [])
  })
  await checkReset()
})
