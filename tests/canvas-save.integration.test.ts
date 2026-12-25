import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq } from "drizzle-orm";
import { projects } from "../drizzle/schema";

const identity = { userId: "test-owner", primaryEmail: null };
const url = process.env.AI_TEST_DATABASE_URL;

test.after(async () => {
  if (!url) return;
  const { db } = await import("../lib/db");
  await db.$client.end();
});

test("canvas revisions reject reordered saves and preserve the authoritative graph", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { saveCanvasSnapshot } = await import("../lib/canvas-save");
  const id = randomUUID();
  t.after(async () => {
    await db.delete(projects).where(eq(projects.id, id));
  });
  await db.insert(projects).values({ id, ownerId: "test-owner", name: "Canvas test" });
  const node = { id: "n", position: { x: 1, y: 2 }, data: { label: "API", shape: "rectangle", color: "#123" } };
  let storage = { flow: { nodes: { n: node }, edges: {} } };
  const writes: string[] = [];
  const services = {
    getStorage: async () => storage,
    putSnapshot: async (_id: string, content: string) => { writes.push(content); return { url: "canvas-test" }; },
  };
  const graph = { nodes: [node], edges: [] };
  const results = await Promise.all([
    saveCanvasSnapshot(identity, id, 0, graph, services),
    saveCanvasSnapshot(identity, id, 0, graph, services),
  ]);
  assert.equal(results.filter(result => "revision" in result).length, 1);
  assert.equal(results.filter(result => "error" in result).length, 1);
  assert.equal(writes.length, 1);
  assert.deepEqual(await saveCanvasSnapshot(identity, id, 1, { nodes: [], edges: [] }, services), { error: "conflict" });
  storage = { flow: { nodes: {}, edges: {} } } as typeof storage;
  assert.equal((await saveCanvasSnapshot(identity, id, 1, { nodes: [], edges: [] }, services)).revision, 2);
  assert.deepEqual(JSON.parse(writes[1]), { nodes: [], edges: [] });
  await assert.rejects(() => saveCanvasSnapshot(identity, id, 2, { nodes: [], edges: [] }, {
    ...services, putSnapshot: async () => { throw new Error("offline"); },
  }));
  const [project] = await db.select().from(projects).where(eq(projects.id, id));
  assert.equal(project.canvasRevision, 2);
});

test("canvas save rejects invalid shared graphs", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { saveCanvasSnapshot } = await import("../lib/canvas-save");
  const id = randomUUID();
  t.after(async () => {
    await db.delete(projects).where(eq(projects.id, id));
  });
  await db.insert(projects).values({ id, ownerId: "test-owner", name: "Invalid canvas test" });
  const badNode = {
    id: "n",
    position: { x: 0, y: 0 },
    data: { label: "API", shape: "triangle", color: "#123" },
  };
  const storage = { flow: { nodes: { n: badNode }, edges: {} } };
  const services = {
    getStorage: async () => storage,
    putSnapshot: async () => { throw new Error("should not write"); },
  };
  const graph = { nodes: [badNode], edges: [] as never[] };
  assert.deepEqual(
    await saveCanvasSnapshot(identity, id, 0, graph, services),
    { error: "invalid" },
  );
  assert.equal((await db.select().from(projects).where(eq(projects.id, id)))[0].canvasRevision, 0);
});

test("canvas save rejects stale revisions and graphs that lag Liveblocks", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  const { db } = await import("../lib/db");
  const { saveCanvasSnapshot } = await import("../lib/canvas-save");
  const id = randomUUID();
  t.after(async () => {
    await db.delete(projects).where(eq(projects.id, id));
  });
  await db.insert(projects).values({ id, ownerId: "test-owner", name: "Two editor canvas test" });
  const nodeV1 = { id: "n", position: { x: 1, y: 2 }, data: { label: "API", shape: "rectangle", color: "#123" } };
  const nodeV2 = { ...nodeV1, position: { x: 9, y: 2 } };
  let storage = { flow: { nodes: { n: nodeV1 }, edges: {} } };
  const writes: string[] = [];
  const services = {
    getStorage: async () => storage,
    putSnapshot: async (_projectId: string, content: string) => {
      writes.push(content);
      return { url: "canvas-test" };
    },
  };
  const editorOne = await saveCanvasSnapshot(identity, id, 0, { nodes: [nodeV1], edges: [] }, services);
  assert.equal("revision" in editorOne && editorOne.revision, 1);
  assert.equal(writes.length, 1);

  assert.deepEqual(
    await saveCanvasSnapshot(identity, id, 0, { nodes: [nodeV1], edges: [] }, services),
    { error: "conflict" },
  );

  storage = { flow: { nodes: { n: nodeV2 }, edges: {} } };
  assert.deepEqual(
    await saveCanvasSnapshot(identity, id, 1, { nodes: [nodeV1], edges: [] }, services),
    { error: "conflict" },
  );
  assert.equal(writes.length, 1);

  const editorTwo = await saveCanvasSnapshot(identity, id, 1, { nodes: [nodeV2], edges: [] }, services);
  assert.equal("revision" in editorTwo && editorTwo.revision, 2);
  assert.deepEqual(JSON.parse(writes[1]).nodes[0].position, { x: 9, y: 2 });
});
