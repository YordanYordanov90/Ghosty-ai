import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseShapeDrop, ShapeToolbar } from "../components/editor/canvas/canvas-presentation";
import { CANVAS_NODE_SHAPES } from "../types/canvas";

test("the toolbar offers an accessible add button for every draggable shape", () => {
  const html = renderToStaticMarkup(createElement(ShapeToolbar, {
    onAddShape: () => {},
    getDragImageEl: () => null,
    onDragPreviewChange: () => {},
  }));
  const buttons = Array.from(html.matchAll(/aria-label="Add (\w+)"/g), (match) =>
    match[1].toLowerCase(),
  );
  assert.deepEqual(buttons, [...CANVAS_NODE_SHAPES]);
  for (const shape of buttons) {
    assert.equal(parseShapeDrop(JSON.stringify({ shape }))?.shape, shape);
  }
});

test("dropped shapes use toolbar sizes and reject unknown shapes and unrelated text", () => {
  assert.deepEqual(parseShapeDrop('{"shape":"circle","width":-1,"height":0}'), {
    shape: "circle", width: 160, height: 160,
  });
  assert.equal(parseShapeDrop('{"shape":"unknown"}'), null);
  assert.equal(parseShapeDrop("unrelated text"), null);
});
