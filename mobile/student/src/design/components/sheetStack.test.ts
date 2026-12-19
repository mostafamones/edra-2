import assert from "node:assert/strict";
import { test } from "node:test";

import { remoteArtworkUri } from "../artwork/catalog.ts";
import { IOS_SHEET_TITLE_START_INSET, SheetStack, sheetKeyboardPadding, sheetTitleStartInset, type SheetEntry } from "./sheetStack.ts";

const entry = (log: string[], name: string): SheetEntry => ({ element: name, onBack: () => log.push(`back:${name}`) });

test("sheets keep presentation order and the top sheet receives back", () => {
  const log: string[] = [];
  const stack = new SheetStack();
  let notified = 0;
  stack.subscribe(() => (notified += 1));
  assert.equal(stack.back(), false, "back passes through with no sheet");
  stack.set(1, entry(log, "a"));
  stack.set(2, entry(log, "b"));
  stack.set(1, entry(log, "a2")); // a re-render keeps its position under b
  assert.deepEqual(stack.snapshot().map(([, e]) => e.element), ["a2", "b"]);
  assert.equal(stack.back(), true);
  assert.deepEqual(log, ["back:b"]);
  stack.set(2, null);
  stack.set(2, null);
  assert.equal(stack.back(), true);
  assert.deepEqual(log, ["back:b", "back:a2"]);
  stack.set(1, null);
  assert.equal(stack.isEmpty, true);
  assert.equal(notified, 5);
});

test("snapshots change only when the stack changes", () => {
  const stack = new SheetStack();
  const same = entry([], "a");
  stack.set(1, same);
  const before = stack.snapshot();
  stack.set(1, same);
  assert.equal(stack.snapshot(), before);
});

test("android sheets clear the keyboard and the navigation bar beneath it", () => {
  assert.equal(sheetKeyboardPadding(0, 48), 0);
  assert.equal(sheetKeyboardPadding(300, 48), 348);
});

test("iOS sheet titles receive a small start inset while Android sheet titles stay unchanged", () => {
  assert.equal(sheetTitleStartInset("ios"), IOS_SHEET_TITLE_START_INSET);
  assert.ok(sheetTitleStartInset("ios") > 0);
  assert.equal(sheetTitleStartInset("android"), 0);
});

test("a failed artwork URI never blocks a later valid one", () => {
  const failed = new Set(["https://cdn.example/broken.png"]);
  assert.equal(remoteArtworkUri("https://cdn.example/broken.png", failed), null);
  assert.equal(remoteArtworkUri("https://cdn.example/ok.png", failed), "https://cdn.example/ok.png");
  assert.equal(remoteArtworkUri(null, failed), null);
  assert.equal(remoteArtworkUri("", new Set()), null);
});
