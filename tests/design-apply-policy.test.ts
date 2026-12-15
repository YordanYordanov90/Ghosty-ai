import assert from "node:assert/strict";
import test from "node:test";
import { resumeDesignApply } from "../lib/design-apply-policy";

test("resumeDesignApply blocks automatic replay after an unconfirmed mutation", () => {
  assert.equal(resumeDesignApply(null), "ready");
  assert.equal(resumeDesignApply("applied"), "already_applied");
  assert.equal(resumeDesignApply("applying"), "uncertain");
});