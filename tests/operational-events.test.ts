import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const testDir = dirname(fileURLToPath(import.meta.url));
import { generationUsage } from "../lib/ai-observability";
import { sanitizeOperationalPayload } from "../lib/operational-events";

test("sanitizeOperationalPayload removes sensitive fields", () => {
  const safe = sanitizeOperationalPayload({
    projectId: "2f4180c4-f2dc-4a05-acac-8657ffacb191",
    kind: "design",
    prompt: "ignored",
    nodes: [],
    secret: "ignored",
  });
  assert.deepEqual(safe, {
    projectId: "2f4180c4-f2dc-4a05-acac-8657ffacb191",
    kind: "design",
  });
});

test("generationUsage reports tokens without prompt content", () => {
  const usage = generationUsage({ inputTokens: 100, outputTokens: 50 });
  assert.equal(usage.model, "gpt-4o");
  assert.equal(usage.inputTokens, 100);
  assert.equal(usage.outputTokens, 50);
  assert.ok(!("prompt" in usage));
});

const WEB_OPERATIONAL_EVENTS = [
  "ai_request_denied",
  "canvas_snapshot_invalid",
  "canvas_snapshot_save_failed",
  "project_cleanup_failed",
  "project_cleanup_dispatch_failed",
] as const;

const WORKER_OPERATIONAL_EVENTS = [
  "ai_generation_usage",
  "ai_generation_finished",
  "ai_generation_attempt_failed",
  "project_deletion_sweep",
] as const;

function readRepoFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    if (name.name === "node_modules" || name.name === ".git") continue;
    const path = join(dir, name.name);
    if (name.isDirectory()) readRepoFiles(path, acc);
    else if (path.endsWith(".ts") || path.endsWith(".tsx")) acc.push(readFileSync(path, "utf8"));
  }
  return acc;
}

test("web operational events are emitted from application code", () => {
  const root = join(testDir, "..");
  const sources = [
    ...readRepoFiles(join(root, "lib")),
    ...readRepoFiles(join(root, "app")),
  ].join("\n");
  for (const event of WEB_OPERATIONAL_EVENTS) {
    assert.match(sources, new RegExp(`["']${event}["']`), `missing ${event}`);
  }
});

test("worker operational events stay in trigger tasks", () => {
  const root = join(testDir, "..");
  const triggerSources = readRepoFiles(join(root, "trigger")).join("\n");
  for (const event of WORKER_OPERATIONAL_EVENTS) {
    assert.match(triggerSources, new RegExp(`["']${event}["']`), `missing ${event}`);
  }
});