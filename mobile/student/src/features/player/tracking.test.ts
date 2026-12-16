import assert from "node:assert/strict";
import { test } from "node:test";

import type { Checkpoint } from "../../api/studentPlayback.ts";
import { CheckpointQueue, RETRY_DELAYS_MS } from "./checkpointQueue.ts";
import { fail, ManualClock, receipt, ScriptedService, SESSION, trackedSession } from "./testSupport.ts";
import { WatchTracker } from "./watchTracker.ts";

/** Plays from `from` to `to` in 0.5 s samples at `rate`, starting at wall time `at` (ms). Returns the end time. */
function play(tracker: WatchTracker, from: number, to: number, at: number, rate = 1): number {
  let position = from;
  let time = at;
  tracker.sample(position, true, rate, time);
  while (position < to) {
    position = Math.min(to, position + 0.5 * rate);
    time += 500;
    tracker.sample(position, true, rate, time);
  }
  return time;
}

test("continuous playback becomes one range; pauses and buffering add nothing", () => {
  const tracker = new WatchTracker();
  let at = play(tracker, 0, 10, 0);
  tracker.sample(10, false, 1, at + 500);
  tracker.sample(10, false, 1, at + 60_000);
  at = play(tracker, 10, 12, at + 60_500);
  // Buffering: the position stalls while playing.
  tracker.sample(12, true, 1, at + 3_000);
  play(tracker, 12, 15, at + 3_000);
  assert.deepEqual(tracker.take(600), [[0, 15]]);
  assert.equal(tracker.hasPending, false);
});

test("seeks never count: explicit seeks, forward jumps and backward jumps", () => {
  const tracker = new WatchTracker();
  let at = play(tracker, 0, 5, 0);
  // A forward jump the elapsed time can't explain (a native-control seek).
  tracker.sample(120, true, 1, at + 500);
  at = play(tracker, 120, 125, at + 500);
  // An explicit ten-second jump, even though it is small.
  tracker.seeked();
  at = play(tracker, 135, 136, at + 100);
  // Backward: replaying is a new range; the server unions duplicates.
  tracker.sample(2, true, 1, at + 500);
  play(tracker, 2, 4, at + 500);
  assert.deepEqual(tracker.take(600), [[0, 5], [120, 125], [135, 136]]);
});

test("playback speed scales what elapsed time can explain", () => {
  const tracker = new WatchTracker();
  play(tracker, 0, 20, 0, 2);
  assert.deepEqual(tracker.take(600), [[0, 20]]);
  // At 1×, a 1 s sample advancing 3 s is a jump.
  tracker.sample(0, true, 1, 0);
  tracker.sample(3, true, 1, 1000);
  assert.deepEqual(tracker.take(600), []);
});

test("a JS pause (Android fullscreen) is credited only when continuous playback explains it", () => {
  const tracker = new WatchTracker();
  tracker.sample(10, true, 1, 0);
  // 60 s of wall time later the video is 60 s further: continuous.
  tracker.sample(70, true, 1, 60_000);
  // Then 10 s later it is 200 s further: a seek inside fullscreen.
  tracker.sample(270, true, 1, 70_000);
  assert.deepEqual(tracker.take(600), [[10, 70]]);
  // Events delivered in a burst after the thread resumes (same wall time) still extend the range.
  tracker.seeked();
  tracker.sample(300, true, 1, 100_000);
  for (let i = 1; i <= 6; i++) tracker.sample(300 + i * 0.5, true, 1, 100_000);
  assert.deepEqual(tracker.take(600), [[300, 303]]);
});

test("take clamps to the duration, drops empty ranges, rounds and limits to 100", () => {
  const tracker = new WatchTracker();
  tracker.restore([[590, 610.0004], [700, 710]]);
  assert.deepEqual(tracker.take(600), [[590, 600]]);
  for (let i = 0; i < 120; i++) tracker.restore([[i * 2, i * 2 + 1]]);
  assert.equal(tracker.take(600).length, 100);
  assert.equal(tracker.take(600).length, 20);
  tracker.restore([[1.23456, 2.98765]]);
  assert.deepEqual(tracker.take(null), [[1.235, 2.988]]);
});

function queueFor(service: ScriptedService, clock: ManualClock, tracker = new WatchTracker()) {
  const receipts: unknown[] = [];
  const stopped: unknown[] = [];
  const queue = new CheckpointQueue({
    session: trackedSession(SESSION, 0, 600),
    tracker,
    clock,
    save: (sessionId, checkpoint) => service.saveCheckpoint({ scope: null as never, academyId: "", lessonId: "" }, sessionId, checkpoint),
    onReceipt: (value) => receipts.push(value),
    onStopped: (failure) => stopped.push(failure),
  });
  return { queue, tracker, receipts, stopped };
}

test("checkpoints start at sequence 1 and increase by one per new checkpoint", async () => {
  const service = new ScriptedService();
  service.checkpoints = [receipt(5), receipt(10)];
  const clock = new ManualClock();
  const { queue, tracker, receipts } = queueFor(service, clock);
  tracker.restore([[0, 5]]);
  queue.flush(5);
  await clock.advance(0);
  tracker.restore([[5, 10]]);
  queue.flush(10);
  await clock.advance(0);
  assert.deepEqual(service.checkpointCalls(), [
    { sequence: 1, positionSeconds: 5, ranges: [[0, 5]] },
    { sequence: 2, positionSeconds: 10, ranges: [[5, 10]] },
  ]);
  assert.equal(receipts.length, 2);
  // Nothing new: no empty checkpoint.
  queue.flush(10);
  await clock.advance(0);
  assert.equal(service.checkpointCalls().length, 2);
});

test("a lost response resends exactly the same sequence and body; new ranges wait for the next sequence", async () => {
  const service = new ScriptedService();
  service.checkpoints = [fail({ kind: "network" }), fail({ kind: "unavailable" }), receipt(5), receipt(9)];
  const clock = new ManualClock();
  const { queue, tracker } = queueFor(service, clock);
  tracker.restore([[0, 5]]);
  queue.flush(5);
  await clock.advance(0);
  tracker.restore([[5, 9]]);
  queue.flush(9); // A timer-driven flush while the first one is unacknowledged resends it unchanged.
  await clock.advance(0);
  await clock.advance(RETRY_DELAYS_MS[1]);
  const calls = service.checkpointCalls();
  const first: Checkpoint = { sequence: 1, positionSeconds: 5, ranges: [[0, 5]] };
  assert.deepEqual(calls.slice(0, 3), [first, first, first]);
  assert.deepEqual(calls[3], { sequence: 2, positionSeconds: 9, ranges: [[5, 9]] });
});

test("429 waits for Retry-After before resending", async () => {
  const service = new ScriptedService();
  service.checkpoints = [fail({ kind: "rate_limited", retryAfter: 30 }), receipt(5)];
  const clock = new ManualClock();
  const { queue, tracker } = queueFor(service, clock);
  tracker.restore([[0, 5]]);
  queue.flush(5);
  await clock.advance(29_000);
  assert.equal(service.checkpointCalls().length, 1);
  await clock.advance(1_000);
  assert.equal(service.checkpointCalls().length, 2);
  assert.deepEqual(service.checkpointCalls()[1], service.checkpointCalls()[0]);
});

test("400 drops that checkpoint and spends its sequence", async () => {
  const service = new ScriptedService();
  service.checkpoints = [fail({ kind: "invalid" }), receipt(3)];
  const clock = new ManualClock();
  const { queue, tracker } = queueFor(service, clock);
  tracker.restore([[0, 5]]);
  queue.flush(5);
  await clock.advance(0);
  tracker.restore([[7, 10]]);
  queue.flush(10);
  await clock.advance(0);
  assert.deepEqual(service.checkpointCalls()[1], { sequence: 2, positionSeconds: 10, ranges: [[7, 10]] });
});

test("an unknown session stops the queue and returns its ranges for a new session", async () => {
  const service = new ScriptedService();
  service.checkpoints = [fail({ kind: "progress", reason: "session" })];
  const clock = new ManualClock();
  const { queue, tracker, stopped } = queueFor(service, clock);
  tracker.restore([[0, 5]]);
  queue.flush(5);
  await clock.advance(0);
  assert.deepEqual(stopped, [{ kind: "progress", reason: "session" }]);
  assert.equal(queue.isStopped, true);
  assert.deepEqual(tracker.take(600), [[0, 5]]);
});

test("content replacement and refusals stop the queue and drop its ranges", async () => {
  for (const failure of [{ kind: "progress", reason: "content_changed" }, { kind: "access_required" }] as const) {
    const service = new ScriptedService();
    service.checkpoints = [fail(failure)];
    const clock = new ManualClock();
    const { queue, tracker, stopped } = queueFor(service, clock);
    tracker.restore([[0, 5]]);
    queue.flush(5);
    await clock.advance(0);
    assert.deepEqual(stopped, [failure]);
    assert.equal(tracker.hasPending, false);
    assert.equal(clock.pending, 0);
  }
});

test("a position-only checkpoint saves the resume point after a seek while paused", async () => {
  const service = new ScriptedService();
  service.checkpoints = [receipt(0, false, 300)];
  const clock = new ManualClock();
  const { queue } = queueFor(service, clock);
  queue.flush(0.4);
  await clock.advance(0);
  assert.equal(service.checkpointCalls().length, 0);
  queue.flush(300);
  await clock.advance(0);
  assert.deepEqual(service.checkpointCalls(), [{ sequence: 1, positionSeconds: 300, ranges: [] }]);
});

test("drain resolves after acknowledgement, or at its timeout", async () => {
  const service = new ScriptedService();
  service.checkpoints = [fail({ kind: "network" })];
  const clock = new ManualClock();
  const { queue, tracker } = queueFor(service, clock);
  tracker.restore([[0, 5]]);
  let drained = false;
  void queue.drain(5, 3_000).then(() => (drained = true));
  await clock.advance(2_500);
  assert.equal(drained, false);
  await clock.advance(500);
  assert.equal(drained, true);
});
