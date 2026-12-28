import assert from "node:assert/strict";
import { test } from "node:test";

import { shortLevel } from "./level.ts";

test("school levels read as their short form; other names stay whole", () => {
  assert.equal(shortLevel("First Preparatory"), "Prep 1");
  assert.equal(shortLevel("Second Secondary"), "Sec 2");
  assert.equal(shortLevel("Third Secondary"), "Sec 3");
  assert.equal(shortLevel("Secondary 2"), "Sec 2");
  assert.equal(shortLevel("Grade 4 Primary"), "Prim 4");
  assert.equal(shortLevel("KG 2"), "KG 2");
  assert.equal(shortLevel("Advanced"), "Advanced");
  assert.equal(shortLevel("الصف الثاني الثانوي"), "الصف الثاني الثانوي");
});
