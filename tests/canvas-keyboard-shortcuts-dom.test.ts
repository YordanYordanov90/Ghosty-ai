import assert from "node:assert/strict";
import test from "node:test";

import { resolveCanvasKeyboardAction } from "../lib/canvas-keyboard-shortcuts";

test(
  "canvas shortcuts ignore focused textarea elements",
  { skip: typeof document === "undefined" },
  () => {
    const textarea = document.createElement("textarea");
    assert.equal(
      resolveCanvasKeyboardAction({
        key: "+",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        defaultPrevented: false,
        target: textarea,
      }),
      null,
    );
  },
);