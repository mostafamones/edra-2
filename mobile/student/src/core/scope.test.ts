import assert from "node:assert/strict";
import { test } from "node:test";

import { LatestRequest, linkSignals } from "./scope.ts";

test("a newer request supersedes and aborts the previous one", () => {
  const slot = new LatestRequest();
  const first = slot.begin();
  assert.ok(first.isCurrent());
  const second = slot.begin();
  assert.equal(first.isCurrent(), false);
  assert.equal(first.signal.aborted, true);
  assert.ok(second.isCurrent());
  assert.equal(second.signal.aborted, false);
});

test("cancel aborts the current request and later begins start fresh", () => {
  const slot = new LatestRequest();
  const ticket = slot.begin();
  slot.cancel();
  assert.equal(ticket.isCurrent(), false);
  assert.equal(ticket.signal.aborted, true);
  slot.cancel();
  const next = slot.begin();
  assert.ok(next.isCurrent());
  assert.equal(ticket.isCurrent(), false, "a superseded ticket never becomes current again");
});

test("linked signals abort with the first input and its reason", () => {
  const a = new AbortController();
  const b = new AbortController();
  const linked = linkSignals(a.signal, undefined, b.signal);
  assert.equal(linked.signal.aborted, false);
  b.abort("gone");
  assert.equal(linked.signal.aborted, true);
  assert.equal(linked.signal.reason, "gone");
  const already = linkSignals(AbortSignal.abort("early"), a.signal);
  assert.equal(already.signal.aborted, true);
  assert.equal(already.signal.reason, "early");
});

test("dispose detaches every listener so long-lived inputs don't accumulate them", () => {
  const scope = new AbortController();
  let added = 0;
  let removed = 0;
  const add = scope.signal.addEventListener.bind(scope.signal);
  const remove = scope.signal.removeEventListener.bind(scope.signal);
  scope.signal.addEventListener = ((...args: Parameters<typeof add>) => {
    added += 1;
    return add(...args);
  }) as typeof add;
  scope.signal.removeEventListener = ((...args: Parameters<typeof remove>) => {
    removed += 1;
    return remove(...args);
  }) as typeof remove;
  for (let i = 0; i < 3; i++) linkSignals(scope.signal, new AbortController().signal).dispose();
  assert.equal(added, 3);
  assert.equal(removed, 3);
  const linked = linkSignals(scope.signal);
  linked.dispose();
  scope.abort();
  assert.equal(linked.signal.aborted, false, "a disposed link no longer follows its inputs");
});
