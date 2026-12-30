import assert from "node:assert/strict";
import test from "node:test";

test("confirmed dispatch publishes once before tracking, even across a reload", async t => {
  // Remount the hook with fresh refs and the same tab's storage.
  t.mock.module("react", { namedExports: {
    useCallback: (callback: unknown) => callback,
    useEffect: () => {},
    useRef: (current: unknown) => ({ current }),
    useState: (value: unknown) => [value, () => {}],
  } });
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  const { useAiSubmission } = await import("../hooks/use-ai-submission");
  const events: string[] = [];
  const accepted = () => events.push("chat");
  let status = 202;
  let tokenAvailable = false;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path.endsWith("/token")) {
      events.push("token");
      return tokenAvailable ? Response.json({ token: "test" }) : Response.json({}, { status: 503 });
    }
    return Response.json(status === 202 ? { runId: "run" } : {}, { status });
  });

  const body = { prompt: "Draw a queue", roomId: "project" };
  const initial = useAiSubmission("design", body.roomId);
  assert.equal(await initial.submit(body, accepted), undefined);
  assert.deepEqual(events, ["chat", "token"]);
  const id = storage.get("ghosty-ai:project:design");
  assert.ok(id);

  tokenAvailable = true;
  const reloaded = useAiSubmission("design", body.roomId);
  assert.equal((await reloaded.submit(body, accepted))?.runId, "run");
  assert.equal(storage.get("ghosty-ai:project:design"), id);
  assert.deepEqual(events, ["chat", "token", "token"]);

  reloaded.clearOperation();
  status = 429;
  await reloaded.submit(body, accepted);
  assert.deepEqual(events, ["chat", "token", "token"]);
  status = 202;
  await reloaded.submit(body, accepted);
  assert.deepEqual(events, ["chat", "token", "token", "chat", "token"]);
});
