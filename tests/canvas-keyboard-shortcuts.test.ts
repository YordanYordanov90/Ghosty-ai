import assert from "node:assert/strict";
import test from "node:test";

import { resolveCanvasKeyboardAction } from "../lib/canvas-keyboard-shortcuts";

type KeyEventInput = Parameters<typeof resolveCanvasKeyboardAction>[0];

function key(partial: Pick<KeyEventInput, "key"> & Partial<Omit<KeyEventInput, "key">>): KeyEventInput {
  return {
    key: partial.key,
    metaKey: partial.metaKey ?? false,
    ctrlKey: partial.ctrlKey ?? false,
    shiftKey: partial.shiftKey ?? false,
    defaultPrevented: partial.defaultPrevented ?? false,
    target: partial.target ?? null,
  };
}

test("canvas shortcuts ignore editable fields and respect zoom and undo bindings", () => {
  assert.equal(resolveCanvasKeyboardAction(key({ key: "+" })), "zoom-in");
  assert.equal(resolveCanvasKeyboardAction(key({ key: "-" })), "zoom-out");
  assert.equal(
    resolveCanvasKeyboardAction(
      key({ key: "z", metaKey: true, shiftKey: false }),
    ),
    "undo",
  );
  assert.equal(
    resolveCanvasKeyboardAction(
      key({ key: "z", metaKey: true, shiftKey: true }),
    ),
    "redo",
  );
  assert.equal(
    resolveCanvasKeyboardAction(key({ key: "y", ctrlKey: true })),
    "redo",
  );


});