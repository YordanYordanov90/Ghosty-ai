import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { inArray } from "drizzle-orm"
import { aiUsage, projects, projectCollaborators, projectSpecs, taskRuns } from "../drizzle/schema"

const url = process.env.AI_TEST_DATABASE_URL

function request(body?: object, method = body ? "POST" : "GET") {
  return new Request("https://test.invalid/", {
    method,
    headers: { "x-ai-operation-id": randomUUID() },
    body: JSON.stringify(body),
  })
}

test("project isolation across API handlers and editor listings", { skip: !url }, async t => {
  process.env.DATABASE_URL = url
  process.env.BLOB_READ_WRITE_TOKEN = "test"
  process.env.LIVEBLOCKS_SECRET_KEY = "sk_test_dummy"
  const a = randomUUID(), b = randomUUID()
  const owner = randomUUID(), other = randomUUID(), editor = randomUUID()
  const specA = randomUUID(), specB = randomUUID()
  const email = editor + "@example.com"
  let userId: string | null = owner
  let verified = true
  const effects: string[] = []

  // tsx loads the handlers via CommonJS. Node 22 otherwise mocks the ESM provider entry points.
  t.mock.module(require.resolve("@clerk/nextjs/server"), { namedExports: {
    auth: async () => ({ userId }),
    currentUser: async () => ({
      primaryEmailAddress: {
        emailAddress: userId === editor ? email : userId + "@example.com",
        verification: { status: verified ? "verified" : "unverified" },
      },
    }),
  } })
  t.mock.module(require.resolve("@vercel/blob"), { namedExports: {
    get: async (path: string) => {
      effects.push("read " + path)
      return { statusCode: 200, stream: new Response(path).body }
    },
    put: async (path: string) => {
      effects.push("write " + path)
      return { url: path }
    },
  } })
  t.mock.module(require.resolve("@liveblocks/node"), { namedExports: {
    Liveblocks: class {
      createRoom(id: string) { effects.push("room " + id) }
      deleteRoom(id: string) { effects.push("delete " + id) }
      getStorageDocument(id: string) {
        effects.push("storage " + id)
        return { flow: { nodes: {}, edges: {} } }
      }
      prepareSession() {
        return {
          allow: (id: string) => effects.push("allow " + id),
          authorize: () => ({ status: 200, body: "room-token" }),
        }
      }
    },
  } })
  t.mock.module(require.resolve("@trigger.dev/sdk"), { namedExports: {
    tasks: { trigger: async (name: string) => {
      effects.push(name)
      return { id: randomUUID() }
    } },
    auth: { createPublicToken: async () => {
      effects.push("run-token")
      return "run-token"
    } },
  } })

  const { db } = await import("../lib/db")
  t.after(async () => {
    try {
      await db.delete(aiUsage).where(inArray(aiUsage.projectId, [a, b]))
      await db.delete(projects).where(inArray(projects.id, [a, b]))
    } finally {
      await db.$client.end()
    }
  })
  const { getCurrentUserIdentity } = await import("../lib/project-access")
  const { fetchEditorProjectsData } = await import("../lib/editor-projects-data")
  const list = await import("../app/api/projects/route")
  const project = await import("../app/api/projects/[projectId]/route")
  const members = await import("../app/api/projects/[projectId]/collaborators/route")
  const canvas = await import("../app/api/projects/[projectId]/canvas/route")
  const specs = await import("../app/api/projects/[projectId]/specs/route")
  const preview = await import("../app/api/projects/[projectId]/specs/[specId]/route")
  const download = await import("../app/api/projects/[projectId]/specs/[specId]/download/route")
  const room = await import("../app/api/liveblocks-auth/route")
  const design = await import("../app/api/ai/design/route")
  const spec = await import("../app/api/ai/spec/route")
  const operation = await import("../app/api/ai/operations/[operationId]/route")
  const { issueRunToken } = await import("../lib/ai-run-token")

  await db.insert(projects).values([
    { id: a, ownerId: owner, name: "Private A" },
    { id: b, ownerId: other, name: "Private B" },
  ])
  await db.insert(projectSpecs).values([
    { id: specA, projectId: a, filePath: "a.md" },
    { id: specB, projectId: b, filePath: "b.md" },
  ])
  const context = (projectId: string, specId: string = specA) => ({ params: Promise.resolve({ projectId, specId }) })
  const save = () => request({ nodes: [], edges: [], expectedRevision: 0 }, "PUT")
  const remove = () => members.DELETE(new Request(`https://test.invalid/?email=${email}`, { method: "DELETE" }), context(a))
  const rename = () => project.PATCH(request({ name: "Renamed" }, "PATCH"), context(a))
  const invite = (address: string) => members.POST(request({ email: address }), context(a))
  const destroy = () => project.DELETE(request(undefined, "DELETE"), context(a))
  async function snapshot() {
    return {
      projects: await db.select().from(projects).where(inArray(projects.id, [a, b])).orderBy(projects.id),
      members: await db.select().from(projectCollaborators).where(inArray(projectCollaborators.projectId, [a, b])),
      usage: await db.select().from(aiUsage).where(inArray(aiUsage.projectId, [a, b])),
      runs: await db.select().from(taskRuns).where(inArray(taskRuns.projectId, [a, b])),
      specs: await db.select().from(projectSpecs).where(inArray(projectSpecs.projectId, [a, b])).orderBy(projectSpecs.id),
      effects: [...effects],
    }
  }
  async function denied(id: string, specId: string) {
    const before = await snapshot()
    const ctx = context(id, specId)
    const calls = {
      canvas: () => canvas.GET(request(), ctx),
      save: () => canvas.PUT(save(), ctx),
      members: () => members.GET(request(), ctx),
      specs: () => specs.GET(request(), ctx),
      preview: () => preview.GET(request(), ctx),
      download: () => download.GET(request(), ctx),
      room: () => room.POST(request({ room: id })),
      design: () => design.POST(request({ roomId: id, prompt: "test" })),
      spec: () => spec.POST(request({ roomId: id })),
    }
    for (const [name, call] of Object.entries(calls)) {
      const response = await call()
      const expected = !userId ? 401 : name === "members" ? 404 : 403
      assert.equal(response.status, expected, name)
      assert.deepEqual(Object.keys(await response.json()).sort(), ["code", "error"], name)
    }
    assert.deepEqual(await snapshot(), before)
  }
  async function sharedIds() {
    const identity = await getCurrentUserIdentity()
    assert.ok(identity)
    const data = await fetchEditorProjectsData(identity)
    return data.sharedProjects.map(p => p.id)
  }

  assert.equal((await rename()).status, 200)
  assert.equal((await invite(email)).status, 201)
  assert.deepEqual((await (await list.GET()).json()).projects.map((p: { id: string }) => p.id), [a])
  await denied(b, specB)
  userId = null
  assert.equal((await list.GET()).status, 401)
  await denied(a, specA)
  userId = other
  await denied(a, specA)
  userId = editor
  verified = false
  assert.deepEqual(await sharedIds(), [])
  await denied(a, specA)
  verified = true
  assert.deepEqual(await sharedIds(), [a])
  await denied(b, specB)

  const visible = await (await specs.GET(request(), context(a))).json()
  assert.deepEqual(visible.specs.map((row: { id: string }) => row.id), [specA])
  const before = await snapshot()
  for (const call of [rename, remove, destroy, () => invite("other@example.com")]) {
    assert.equal((await call()).status, 403)
  }
  for (const route of [preview, download]) {
    assert.equal((await route.GET(request(), context(a, specB))).status, 404)
  }
  assert.deepEqual(await snapshot(), before)
  for (const route of [preview, download]) {
    assert.equal(await (await route.GET(request(), context(a))).text(), "a.md")
  }
  assert.equal((await canvas.GET(request(), context(a))).status, 200)
  assert.equal((await canvas.PUT(save(), context(a))).status, 200)
  assert.equal((await room.POST(request({ room: a }))).status, 200)
  assert.deepEqual(effects.filter(effect => effect.startsWith("allow ")), ["allow " + a])
  const dispatched = await design.POST(request({ roomId: a, prompt: "test" }))
  assert.equal(dispatched.status, 202)
  const { runId, operationId } = await dispatched.json()
  assert.ok(runId && operationId)
  const recover = () => operation.GET(request(), { params: Promise.resolve({ operationId }) })
  const token = () => issueRunToken(request({ runId }))
  assert.equal((await recover()).status, 200)
  assert.equal((await token()).status, 200)

  async function privateRunDenied() {
    const count = effects.length
    assert.equal((await recover()).status, 404)
    assert.equal((await token()).status, 403)
    assert.equal(effects.length, count)
  }
  userId = owner
  await privateRunDenied()
  assert.equal((await remove()).status, 204)
  userId = editor
  assert.deepEqual(await sharedIds(), [])
  await denied(a, specA)
  await privateRunDenied()
  userId = owner
  assert.equal((await invite(email)).status, 201)
  assert.equal((await destroy()).status, 202)
  await denied(a, specA)
  assert.deepEqual((await (await list.GET()).json()).projects, [])
  userId = editor
  assert.deepEqual(await sharedIds(), [])
  await denied(a, specA)
  await privateRunDenied()
})
