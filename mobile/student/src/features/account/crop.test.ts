import assert from "node:assert/strict";
import { test } from "node:test";

import { clampOffset, cropRect, imageLayout, zoomOffset } from "./crop.ts";

test("clampOffset keeps landscape image covering square viewport", () => {
  const image = { width: 1000, height: 500 };
  const clamped = clampOffset({ x: 500, y: 500 }, image, 200, 1);
  // At zoom 1, scaled size is 400x200 inside 200x200 -> maxX = 100, maxY = 0.
  assert.deepEqual(clamped, { x: 100, y: 0 });
});

test("zoomOffset scales offset around viewport centre and clamps", () => {
  const image = { width: 1000, height: 1000 };
  const next = zoomOffset({ x: 50, y: 0 }, image, 200, 2, 1);
  assert.deepEqual(next, { x: 0, y: 0 });
});

test("cropRect returns centered square matching zoom", () => {
  const image = { width: 1000, height: 1000 };
  assert.deepEqual(cropRect(image, 200, 1, { x: 0, y: 0 }), { originX: 0, originY: 0, width: 1000, height: 1000 });
  assert.deepEqual(cropRect(image, 200, 2, { x: 0, y: 0 }), { originX: 250, originY: 250, width: 500, height: 500 });
});

test("imageLayout positions image centred at zero offset", () => {
  const layout = imageLayout({ width: 1000, height: 500 }, 200, 1, { x: 0, y: 0 });
  assert.deepEqual(layout, { width: 400, height: 200, left: -100, top: 0 });
});
