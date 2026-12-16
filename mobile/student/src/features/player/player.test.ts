import assert from "node:assert/strict";
import { test } from "node:test";

import type { PlaybackRefusal } from "../../api/studentPlayback.ts";
import { AccountScope } from "../../core/scope.ts";
import { formatTime, refusalMessage, spokenTime } from "./messages.ts";
import { autoAdvanceTarget, type PlayerNeighbor } from "./neighbors.ts";
import { CHECKPOINT_INTERVAL_MS, PlayerModel, RENEW_LEAD_MS, type PlayerProgress, type PlayerSurface } from "./playerModel.ts";
import { PlaybackPreferences, playbackPreferencesFor, speedLabel } from "./preferences.ts";
import {
  ACADEMY,
  fail,
  ITEM,
  LESSON,
  ManualClock,
  ok,
  receipt,
  ScriptedService,
  SESSION,
  SESSION_2,
  streamMaterial,
  trackedSession,
} from "./testSupport.ts";
import { allowEmbedNavigation, embedCommandScript, embedOrigin, parseEmbedMessage, youtubeEmbedHtml } from "./youtubeEmbed.ts";

const T0 = Date.parse("2026-12-16T10:00:00.000Z");
const at = (ms: number) => new Date(T0 + ms).toISOString();

class FakeSurface implements PlayerSurface {
  commands: string[] = [];
  play() {
    this.commands.push("play");
  }
  pause() {
    this.commands.push("pause");
  }
  seekTo(seconds: number) {
    this.commands.push(`seek:${seconds}`);
  }
  setRate(rate: number) {
    this.commands.push(`rate:${rate}`);
  }
}

function setup(service: ScriptedService, options: { resumeHint?: number } = {}) {
  const clock = new ManualClock();
  const scope = new AccountScope("student");
  const progress: PlayerProgress[] = [];
  const refusals: PlaybackRefusal[] = [];
  const model = new PlayerModel({
    service,
    scope,
    item: { academyId: ACADEMY, lessonId: LESSON, itemId: ITEM, title: "Centripetal acceleration" },
    preferences: new PlaybackPreferences(),
    resumeHint: options.resumeHint,
    clock,
    callbacks: { onProgress: (value) => progress.push(value), onRefused: (value) => refusals.push(value) },
  });
  const surface = new FakeSurface();
  model.attach(surface);
  return { model, clock, scope, surface, progress, refusals };
}

/** Plays `seconds` of media in 0.5 s samples. */
async function playFor(model: PlayerModel, clock: ManualClock, seconds: number) {
  if (model.source) model.sourceReady(model.source.key);
  if (!model.playing) model.playingChanged(true);
  const start = model.position;
  for (let t = 0.5; t <= seconds; t += 0.5) {
    await clock.advance(500);
    model.timeUpdate(start + t, true);
  }
}

test("opens with authorization and a progress session, resuming at the saved position", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 258, 764))];
  const { model, clock } = setup(service, { resumeHint: 100 });
  model.start();
  assert.equal(model.phase.kind, "loading");
  await clock.advance(0);
  assert.equal(model.phase.kind, "ready");
  assert.equal(model.source?.startAt, 258);
  assert.equal(model.source?.autoplay, false);
  assert.equal(model.trackingState, "tracked");
  assert.equal(model.duration, 764);
  assert.equal(service.count("authorize"), 1);
  assert.equal(service.count("session"), 1);
});

test("a resume position near the end starts over", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 762, 764))];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  assert.equal(model.source?.startAt, 0);
});

test("checkpoints every five seconds of playback with played ranges only; seeks don't count", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [(checkpoint) => receipt(checkpoint.ranges.reduce((sum, [a, b]) => sum + b - a, 0), false, checkpoint.positionSeconds)];
  const { model, clock, surface, progress } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, CHECKPOINT_INTERVAL_MS / 1000);
  assert.deepEqual(service.checkpointCalls(), [{ sequence: 1, positionSeconds: 5, ranges: [[0, 5]] }]);
  model.seekTo(300);
  assert.ok(surface.commands.includes("seek:300"));
  await playFor(model, clock, 3);
  model.playingChanged(false);
  await clock.advance(0);
  assert.deepEqual(service.checkpointCalls()[1], { sequence: 2, positionSeconds: 303, ranges: [[300, 303]] });
  assert.equal(progress.at(-1)?.watchedSeconds, 3);
  // A ten-second jump is a seek too.
  model.skip(10);
  assert.equal(model.position, 313);
});

test("untracked YouTube plays without checkpoints", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok({ itemId: ITEM, kind: "video", source: "youtube", youtubeId: "aqz-KE-bpKQ", expiresAt: at(15 * 60_000) })];
  service.sessions = [ok({ sessionId: SESSION, itemId: ITEM, tracked: false, durationSeconds: null, positionSeconds: 0 })];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  assert.equal(model.trackingState, "untracked");
  await playFor(model, clock, 12);
  model.playingChanged(false);
  await clock.advance(0);
  assert.equal(service.count("checkpoint"), 0);
});

test("PROGRESS_UNAVAILABLE duration on opening plays untracked", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [fail({ kind: "progress", reason: "duration" })];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  assert.equal(model.phase.kind, "ready");
  assert.equal(model.trackingState, "untracked");
});

test("a session that fails to open is retried in the background and receives the ranges played meanwhile", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [fail({ kind: "network" }), ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(4)];
  const { model, clock } = setup(service, { resumeHint: 40 });
  model.start();
  await clock.advance(0);
  assert.equal(model.phase.kind, "ready");
  assert.equal(model.trackingState, "pending");
  assert.equal(model.source?.startAt, 40);
  await playFor(model, clock, 4);
  model.playingChanged(false);
  await clock.advance(5_000);
  assert.equal(model.trackingState, "tracked");
  assert.deepEqual(service.checkpointCalls(), [{ sequence: 1, positionSeconds: 44, ranges: [[40, 44]] }]);
});

test("placeholder and document items never load a player", async () => {
  for (const [material, phase] of [
    [{ itemId: ITEM, kind: "video", source: "placeholder", expiresAt: at(60_000) }, "placeholder"],
    [{ itemId: ITEM, kind: "document", url: "https://storage.example/doc.pdf", expiresAt: at(60_000) }, "document"],
  ] as const) {
    const service = new ScriptedService();
    service.authorizations = [ok(material)];
    service.sessions = [fail({ kind: "material_unavailable" })];
    const { model, clock } = setup(service);
    model.start();
    await clock.advance(60_000);
    assert.equal(model.phase.kind, phase);
    assert.equal(model.source, null);
    assert.equal(service.count("authorize"), 1, "no retry loop");
  }
});

test("refusals at opening stop before anything plays and ask the owner to reread", async () => {
  const refusals = [{ kind: "access_required" }, { kind: "order_required" }, { kind: "learning_unavailable", reason: "suspended" }, { kind: "not_found" }] as const;
  for (const refusal of refusals) {
    const service = new ScriptedService();
    service.authorizations = [fail(refusal)];
    service.sessions = [fail(refusal)];
    const { model, clock, refusals: seen } = setup(service);
    model.start();
    await clock.advance(0);
    assert.deepEqual(model.phase, { kind: "refused", refusal });
    assert.equal(model.source, null);
    assert.deepEqual(seen, [refusal]);
    assert.equal(clock.pending, 0);
  }
});

test("transient opening failures keep the place and retry on request", async () => {
  const service = new ScriptedService();
  service.authorizations = [fail({ kind: "provider" }), ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 120, 600))];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  assert.deepEqual(model.phase, { kind: "failed", failure: "provider" });
  model.retry();
  await clock.advance(0);
  assert.equal(model.phase.kind, "ready");
  assert.equal(model.source?.startAt, 120);
});

test("credentials renew before expiry; a paused stream swaps in at the current position", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(10 * 60_000), "https://stream.example/a.m3u8?token=1")), ok(streamMaterial(at(25 * 60_000), "https://stream.example/a.m3u8?token=2"))];
  service.sessions = [ok(trackedSession(SESSION, 30, 600))];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  const first = model.source!;
  await clock.advance(10 * 60_000 - RENEW_LEAD_MS - 1);
  assert.equal(service.count("authorize"), 1);
  await clock.advance(1);
  assert.equal(service.count("authorize"), 2);
  assert.notEqual(model.source?.key, first.key);
  assert.equal(model.source?.material.source === "stream" && model.source.material.streamUrl, "https://stream.example/a.m3u8?token=2");
  assert.equal(model.source?.startAt, 30);
  assert.equal(service.count("session"), 1, "a progress session continues across renewals");
});

test("while playing, renewed credentials wait for a pause instead of interrupting", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(2 * 60_000), "https://stream.example/a.m3u8?token=1")), ok(streamMaterial(at(17 * 60_000), "https://stream.example/a.m3u8?token=2"))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  const key = model.source!.key;
  await playFor(model, clock, 61);
  assert.equal(service.count("authorize"), 2);
  assert.equal(model.source?.key, key);
  model.playingChanged(false);
  assert.notEqual(model.source?.key, key);
  assert.equal(model.source?.startAt, 61);
});

test("a renewal refusal stops playback at once (expired or revoked access)", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(2 * 60_000))), fail({ kind: "access_required" })];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock, surface, refusals } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 61);
  assert.deepEqual(model.phase, { kind: "refused", refusal: { kind: "access_required" } });
  assert.equal(model.source, null);
  assert.equal(surface.commands.at(-1), "pause");
  assert.deepEqual(refusals, [{ kind: "access_required" }]);
  assert.equal(clock.pending, 0);
  // Nothing more is saved for the refused playback.
  const saved = service.count("checkpoint");
  model.timeUpdate(70, true);
  await clock.advance(30_000);
  assert.equal(service.count("checkpoint"), saved);
});

test("a transient renewal failure retries with backoff and keeps playing", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(2 * 60_000))), fail({ kind: "network" }), ok(streamMaterial(at(20 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(60_000);
  assert.equal(service.count("authorize"), 2);
  assert.equal(model.phase.kind, "ready");
  await clock.advance(5_000);
  assert.equal(service.count("authorize"), 3);
  assert.equal(model.phase.kind, "ready");
});

test("a player error re-authorizes and continues at the position; repeated errors ask the student", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 2);
  const key = model.source!.key;
  model.playbackError();
  await clock.advance(0);
  assert.equal(service.count("authorize"), 2);
  assert.notEqual(model.source?.key, key);
  assert.equal(model.source?.startAt, 2);
  assert.equal(model.source?.autoplay, true);
  model.playbackError();
  await clock.advance(0);
  model.playbackError();
  assert.deepEqual(model.phase, { kind: "failed", failure: "playback" });
  assert.equal(model.source, null);
});

test("an unknown session opens a new one carrying the unacknowledged ranges", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600)), ok(trackedSession(SESSION_2, 5, 600))];
  service.checkpoints = [fail({ kind: "progress", reason: "session" }), receipt(5)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 5);
  await clock.advance(0);
  assert.equal(service.count("session"), 2);
  const calls = service.calls.filter((call) => call.kind === "checkpoint");
  assert.equal(calls[1].sessionId, SESSION_2);
  assert.deepEqual(calls[1].checkpoint, { sequence: 1, positionSeconds: 5, ranges: [[0, 5]] });
});

test("replaced content drops the old ranges and loads again", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000), "https://stream.example/old.m3u8")), ok(streamMaterial(at(15 * 60_000), "https://stream.example/new.m3u8"))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600)), ok(trackedSession(SESSION_2, 0, 420))];
  service.checkpoints = [fail({ kind: "progress", reason: "content_changed" })];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 5);
  await clock.advance(0);
  assert.equal(service.count("authorize"), 2);
  assert.equal(model.duration, 420);
  assert.equal(model.source?.material.source === "stream" && model.source.material.streamUrl, "https://stream.example/new.m3u8");
  assert.equal(service.count("checkpoint"), 1);
});

test("the ending saves the final checkpoint before resolving; the server decides completion", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 596, 600))];
  service.checkpoints = [receipt(560, true, 600)];
  const { model, clock, progress } = setup(service);
  model.start();
  await clock.advance(0);
  // Resume near the end restarts at 0; seek to the last seconds.
  model.seekTo(597);
  await playFor(model, clock, 3);
  await model.playbackEnded();
  assert.equal(model.finished, true);
  assert.equal(model.progress?.completed, true);
  assert.equal(progress.at(-1)?.completed, true);
  assert.deepEqual(service.checkpointCalls().at(-1)?.ranges, [[597, 600]]);
});

test("backgrounding pauses and saves; foregrounding renews lapsed credentials", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(2)];
  const { model, clock, surface } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 2);
  model.background();
  await clock.advance(0);
  assert.ok(surface.commands.includes("pause"));
  assert.equal(service.count("checkpoint"), 1);
  await clock.advance(0);
  (clock as unknown as { time: number }).time = T0 + 15 * 60_000;
  model.foreground();
  await clock.advance(0);
  assert.equal(service.count("authorize"), 2);
});

test("an ended account discards everything without another request", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const { model, clock, scope } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 3);
  const requests = service.calls.length;
  scope.end();
  assert.equal(model.phase.kind, "closed");
  assert.equal(model.source, null);
  assert.equal(model.progress, null);
  await clock.advance(20 * 60_000);
  assert.equal(service.calls.length, requests);
});

test("an answer that arrives after the account ended commits nothing", async () => {
  const service = new ScriptedService();
  let release: (value: unknown) => void = () => undefined;
  service.authorizations = [new Promise((resolve) => (release = resolve)).then(() => ok(streamMaterial(at(15 * 60_000))))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const { model, clock, scope } = setup(service);
  model.start();
  scope.end();
  release(null);
  await clock.advance(0);
  assert.equal(model.source, null);
  assert.equal(model.phase.kind, "closed");
});

test("closing saves pending progress once with the account scope only, then stops", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(3)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 3);
  model.close();
  await clock.advance(0);
  const saves = service.calls.filter((call) => call.kind === "checkpoint");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].lesson.signal, undefined);
  assert.equal(model.phase.kind, "closed");
  await clock.advance(20 * 60_000);
  assert.equal(service.count("authorize"), 1);
});

test("time samples before the new source is ready are ignored", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 200, 600))];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  model.timeUpdate(0, false);
  assert.equal(model.position, 200);
  model.sourceReady(model.source!.key);
  model.timeUpdate(200.5, false);
  assert.equal(model.position, 200.5);
});

test("speed follows the shared preference", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession())];
  const { model, surface } = setup(service);
  assert.equal(surface.commands[0], "rate:1");
  model.cycleSpeed();
  assert.equal(surface.commands.at(-1), "rate:1.25");
  assert.equal(model.speed, 1.25);
});

test("preferences: auto-advance on by default, reversible; speeds cycle; per account", () => {
  const preferences = new PlaybackPreferences();
  assert.equal(preferences.autoAdvance, true);
  preferences.setAutoAdvance(false);
  assert.equal(preferences.autoAdvance, false);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(() => preferences.cycleSpeed()), [1.25, 1.5, 1.75, 2, 0.75, 1]);
  assert.equal(speedLabel(1), "1×");
  assert.equal(speedLabel(1.25), "1.25×");
  const a = new AccountScope("a");
  const b = new AccountScope("b");
  playbackPreferencesFor(a).setAutoAdvance(false);
  assert.equal(playbackPreferencesFor(a).autoAdvance, false);
  assert.equal(playbackPreferencesFor(b).autoAdvance, true);
});

test("auto-advance only to an eligible next video with the preference on", () => {
  const video: PlayerNeighbor<string> = { target: "next", title: "Worked example", kind: "video", eligible: true };
  assert.equal(autoAdvanceTarget(video, true), video);
  assert.equal(autoAdvanceTarget(video, false), null);
  assert.equal(autoAdvanceTarget({ ...video, eligible: false }, true), null);
  assert.equal(autoAdvanceTarget({ ...video, kind: "other" }, true), null);
  assert.equal(autoAdvanceTarget(null, true), null);
});

test("time formatting and spoken positions", () => {
  assert.equal(formatTime(258), "4:18");
  assert.equal(formatTime(764), "12:44");
  assert.equal(formatTime(3725), "1:02:05");
  assert.equal(formatTime(null), "0:00");
  assert.equal(formatTime(-3), "0:00");
  assert.equal(spokenTime(258), "4 minutes 18 seconds");
  assert.equal(spokenTime(61), "1 minute 1 second");
  assert.equal(spokenTime(0), "0 seconds");
});

test("refusal messages never disclose staff reasons", () => {
  assert.deepEqual(refusalMessage({ kind: "learning_unavailable", reason: "suspended" }, "Newton Academy"), {
    title: "Online access suspended",
    message: "Contact Newton Academy to restore access.",
  });
  assert.equal(refusalMessage({ kind: "learning_unavailable", reason: "unavailable" }, null).title, "Lessons aren't available right now.");
  assert.equal(refusalMessage({ kind: "order_required" }, null).title, "Watch the earlier lesson first.");
  assert.equal(refusalMessage({ kind: "access_required" }, null).title, "Your access to this lesson has ended.");
});

test("the YouTube embed interpolates only validated values", () => {
  const html = youtubeEmbedHtml("aqz-KE-bpKQ", 42.9, "https://learn.edra.example/path?x=1");
  assert.ok(html);
  assert.ok(html.includes('"videoId":"aqz-KE-bpKQ"'));
  assert.ok(html.includes('"start":42'));
  assert.ok(html.includes('"origin":"https://learn.edra.example"'));
  assert.ok(html.includes("https://www.youtube-nocookie.com"));
  assert.equal(youtubeEmbedHtml("bad</script>", 0, "https://learn.edra.example"), null);
  assert.equal(youtubeEmbedHtml("aqz-KE-bpKQ", 0, "http://learn.edra.example"), null);
  assert.equal(embedOrigin("https://user:pw@learn.edra.example"), null);
  assert.equal(embedCommandScript({ type: "seek", seconds: 12 }), 'window.__edra && window.__edra({"type":"seek","seconds":12}); true;');
});

test("embed messages are parsed strictly", () => {
  assert.deepEqual(parseEmbedMessage('{"type":"ready"}'), { type: "ready" });
  assert.deepEqual(parseEmbedMessage('{"type":"time","position":3.5,"state":1,"rate":1,"duration":634}'), { type: "time", position: 3.5, state: 1, rate: 1, duration: 634 });
  assert.equal(parseEmbedMessage('{"type":"time","position":-1,"state":1,"rate":1,"duration":634}'), null);
  assert.equal(parseEmbedMessage('{"type":"time","position":"3","state":1,"rate":1,"duration":634}'), null);
  assert.equal(parseEmbedMessage('{"type":"navigate","url":"https://evil.example"}'), null);
  assert.equal(parseEmbedMessage("not json"), null);
  assert.equal(parseEmbedMessage("x".repeat(2000)), null);
});

test("embed navigation stays inside the embed", () => {
  const base = "https://learn.edra.example";
  assert.equal(allowEmbedNavigation("about:blank", true, base), true);
  assert.equal(allowEmbedNavigation("https://learn.edra.example/", true, base), true);
  assert.equal(allowEmbedNavigation("https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ", false, base), true);
  assert.equal(allowEmbedNavigation("https://www.youtube.com/watch?v=aqz-KE-bpKQ", true, base), false);
  assert.equal(allowEmbedNavigation("https://learn.edra.example/api/v1/student/lessons", true, base), false);
  assert.equal(allowEmbedNavigation("https://evil.example/", false, base), false);
  assert.equal(allowEmbedNavigation("http://www.youtube.com/embed/x", false, base), false);
  assert.equal(allowEmbedNavigation("intent://youtube", true, base), false);
  assert.equal(allowEmbedNavigation("vnd.youtube:aqz-KE-bpKQ", false, base), false);
});
