/**
 * Maps product scenarios to automated regression tests. Fails if expected test files
 * are removed; does not replace manual staging verification in docs/release-verification.md.
 */
import assert from "node:assert/strict";
import { accessSync } from "node:fs";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const journeyCoverage: { scenario: string; tests: string[] }[] = [
  {
    scenario: "Access",
    tests: ["tests/project-access.test.ts", "tests/project-deletion.integration.test.ts"],
  },
  {
    scenario: "Collaboration",
    tests: ["tests/canvas-save.integration.test.ts", "tests/canvas-template-import.test.ts"],
  },
  {
    scenario: "Recovery",
    tests: ["tests/canvas-recovery.test.ts", "tests/canvas-save.integration.test.ts"],
  },
  {
    scenario: "AI feedback",
    tests: [
      "tests/ai-run-tracking.test.ts",
      "tests/ai-operation.integration.test.ts",
      "tests/design-apply.integration.test.ts",
    ],
  },
  {
    scenario: "Export",
    tests: ["tests/spec-artifact.integration.test.ts"],
  },
  {
    scenario: "Quota",
    tests: ["tests/ai-limits.test.ts", "tests/ai-usage.integration.test.ts"],
  },
  {
    scenario: "Deletion",
    tests: ["tests/project-deletion.test.ts", "tests/project-deletion.integration.test.ts"],
  },
];

for (const { scenario, tests: files } of journeyCoverage) {
  test(`release journey regression files exist: ${scenario}`, () => {
    for (const file of files) {
      accessSync(join(root, file));
    }
    assert.ok(files.length > 0);
  });
}