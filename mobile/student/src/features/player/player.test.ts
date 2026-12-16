import assert from "node:assert/strict";
import { test } from "node:test";

import type { Material, PlaybackRefusal, PlaybackResult } from "../../api/studentPlayback.ts";
import { AccountScope } from "../../core/scope.ts";
import { formatTime, refusalMessage, spokenTime } from "./messages.ts";
import { autoAdvanceTarget, type PlayerNeighbor } from "./neighbors.ts";
import { CHECKPOINT_INTERVAL_MS, PlayerModel, RENEW_LEAD_MS, type PlayerProgress, type PlayerSource, type PlayerSurface } from "./playerModel.ts";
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

test("auto-advance starts the authorized next video at its saved position only in the foreground", async () => {
  for (const background of [false, true]) {
    const service = new ScriptedService();
    service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
    service.sessions = [ok(trackedSession(SESSION, 90, 596))];
    const { model, clock } = setup(service);
    model.start(true);
    if (background) model.background();
    await clock.advance(0);
    assert.equal(model.source?.startAt, 90);
    assert.equal(model.source?.autoplay, !background);
  }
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
    assert.equal(service.count("session"), 0, "no progress session for a placeholder or document");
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
    assert.equal(service.count("session"), 0, "authorization is checked before a session opens");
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

test("an end event before playback cannot replace the saved position or trigger auto-advance", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 90, 596))];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  assert.equal(await model.playbackEnded(), false);
  assert.ok(model.source);
  model.sourceReady(model.source.key);
  model.timeUpdate(90, false);
  assert.equal(await model.playbackEnded(), false);
  assert.equal(model.finished, false);
  assert.equal(model.position, 90);
  assert.equal(service.count("checkpoint"), 0);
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

// MARK: Reliability

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const setTime = (clock: ManualClock, ms: number) => ((clock as unknown as { time: number }).time = T0 + ms);
const youtube = (expiresAt: string) => ({ itemId: ITEM, kind: "video" as const, source: "youtube" as const, youtubeId: "aqz-KE-bpKQ", expiresAt });

test("closing while a checkpoint is in flight still sends the ranges played after it", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const first = deferred<ReturnType<typeof receipt>>();
  service.checkpoints = [first.promise, receipt(8)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 5);
  assert.equal(service.count("checkpoint"), 1);
  for (let t = 5.5; t <= 8; t += 0.5) {
    await clock.advance(500);
    model.timeUpdate(t, true);
  }
  model.close();
  first.resolve(receipt(5));
  await clock.advance(0);
  assert.deepEqual(service.checkpointCalls()[1], { sequence: 2, positionSeconds: 8, ranges: [[5, 8]] });
  await clock.advance(20_000);
  assert.equal(service.count("checkpoint"), 2);
});

test("the account ending during the closing save stops it", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [fail({ kind: "network" })];
  const { model, clock, scope } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 3);
  model.close();
  await clock.advance(0);
  scope.end();
  const saves = service.count("checkpoint");
  await clock.advance(60_000);
  assert.equal(service.count("checkpoint"), saves);
});

test("a paused pre-seek sample at 0 never replaces the resume position", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 258, 600))];
  service.checkpoints = [receipt(0, false, 258)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  model.sourceReady(model.source!.key);
  model.timeUpdate(0, false);
  await clock.advance(10_000);
  model.timeUpdate(0, false);
  assert.equal(model.position, 258);
  model.background();
  await model.drain(1_000);
  assert.ok(service.checkpointCalls().every((checkpoint) => checkpoint.positionSeconds !== 0), "resume position kept on the server");
  // A repeated ready report doesn't re-arm or clear anything; the first real sample is accepted.
  model.sourceReady(model.source!.key);
  model.timeUpdate(258.2, false);
  assert.equal(model.position, 258.2);
});

test("stale native samples after small seeks are ignored and never bridge the jump", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 100, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 2);
  // Forward three seconds; the native player still reports the old position once.
  model.seekTo(105);
  await clock.advance(250);
  model.timeUpdate(102.3, true);
  assert.equal(model.position, 105);
  await clock.advance(250);
  model.timeUpdate(105.5, true);
  await clock.advance(500);
  model.timeUpdate(106, true);
  // Back three seconds; a stale sample just past the old position.
  model.seekTo(103);
  await clock.advance(250);
  model.timeUpdate(106.3, true);
  assert.equal(model.position, 103);
  await clock.advance(250);
  model.timeUpdate(103.5, true);
  await clock.advance(500);
  model.timeUpdate(104, true);
  model.playingChanged(false);
  await model.drain(1_000);
  const ranges = service.checkpointCalls().flatMap((checkpoint) => checkpoint.ranges);
  assert.deepEqual(ranges, [[100, 102], [103, 104], [105, 106]]);
});

test("a seek the native player never performed is accepted after it keeps playing", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 2);
  model.seekTo(40);
  let position = 2;
  for (let i = 0; i < 12; i++) {
    await clock.advance(500);
    position += 0.5;
    model.timeUpdate(position, true);
  }
  assert.equal(model.position, position);
});

test("YouTube ranges use the speed the player reports", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(youtube(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  model.sourceReady(model.source!.key);
  model.playingChanged(true);
  // Delayed samples four seconds apart at 2× (the student chose 2× in YouTube's menu; the preference is 1×).
  for (let t = 8; t <= 16; t += 8) {
    await clock.advance(4_000);
    model.timeUpdate(t, true, 2);
  }
  model.playingChanged(false);
  await model.drain(1_000);
  assert.deepEqual(service.checkpointCalls().flatMap((checkpoint) => checkpoint.ranges), [[0, 16]]);
});

test("capped credentials renew once, don't reload, and stop at the hard expiry even while paused", async () => {
  const service = new ScriptedService();
  const capped = at(30_000);
  service.authorizations = [ok(streamMaterial(capped, "https://stream.example/a.m3u8?token=1")), ok(streamMaterial(capped, "https://stream.example/a.m3u8?token=2")), fail({ kind: "access_required" })];
  service.sessions = [ok(trackedSession(SESSION, 30, 600))];
  const { model, clock, surface, refusals } = setup(service);
  model.start();
  await clock.advance(0);
  const key = model.source!.key;
  await clock.advance(29_000);
  assert.equal(service.count("authorize"), 2, "one early renewal, not one every five seconds");
  assert.equal(model.source?.key, key, "the paused source isn't reloaded for the same lifetime");
  await clock.advance(1_000);
  assert.equal(service.count("authorize"), 3);
  assert.deepEqual(model.phase, { kind: "refused", refusal: { kind: "access_required" } });
  assert.equal(model.source, null);
  assert.ok(surface.commands.includes("pause"));
  assert.deepEqual(refusals, [{ kind: "access_required" }]);
});

test("the hard expiry keeps the place when authorization succeeds again, and asks on a transient failure", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(20_000))), ok(streamMaterial(at(20_000))), ok(streamMaterial(at(15 * 60_000), "https://stream.example/a.m3u8?token=3"))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 4);
  model.playingChanged(false);
  await clock.advance(20_000 - 4_000);
  assert.equal(model.phase.kind, "ready");
  assert.equal(model.source?.material.source === "stream" && model.source.material.streamUrl, "https://stream.example/a.m3u8?token=3");
  assert.equal(model.source?.startAt, 4);

  const flaky = new ScriptedService();
  flaky.authorizations = [ok(streamMaterial(at(20_000))), ok(streamMaterial(at(20_000))), fail({ kind: "network" })];
  flaky.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const second = setup(flaky);
  second.model.start();
  await second.clock.advance(20_000);
  assert.deepEqual(second.model.phase, { kind: "failed", failure: "network" });
  assert.equal(second.model.source, null);
  assert.equal(second.clock.pending, 0);
});

test("credentials that lapsed in the background stop the source on return and authorize again", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000))), fail({ kind: "access_required" })];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(2)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 2);
  model.background();
  setTime(clock, 16 * 60_000);
  model.foreground();
  assert.equal(model.source, null, "nothing expired stays mounted while authorizing");
  await clock.advance(0);
  assert.deepEqual(model.phase, { kind: "refused", refusal: { kind: "access_required" } });
});

test("expired pending credentials are never swapped in", async () => {
  const service = new ScriptedService();
  service.authorizations = [
    ok(streamMaterial(at(2 * 60_000), "https://stream.example/a.m3u8?token=1")),
    ok(streamMaterial(at(3 * 60_000), "https://stream.example/a.m3u8?token=2")),
    ok(streamMaterial(at(20 * 60_000), "https://stream.example/a.m3u8?token=3")),
  ];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 61);
  assert.equal(service.count("authorize"), 2, "renewed while playing; waiting for a pause");
  // The JS clock was suspended past the pending credentials' expiry; the player then fails.
  setTime(clock, 4 * 60_000);
  model.playbackError(model.source!.key);
  await clock.advance(0);
  assert.equal(service.count("authorize"), 3);
  assert.equal(model.source?.material.source === "stream" && model.source.material.streamUrl, "https://stream.example/a.m3u8?token=3");
});

test("one native failure reported twice counts once; a stale source's failure is ignored", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  const key = model.source!.key;
  model.playbackError(key);
  model.playbackError(key);
  await clock.advance(0);
  assert.equal(service.count("authorize"), 2);
  const next = model.source!.key;
  model.playbackError(key);
  model.sourceReady(key);
  await clock.advance(0);
  assert.equal(service.count("authorize"), 2);
  assert.equal(model.source?.key, next);
  model.timeUpdate(50, false);
  assert.equal(model.position, 0, "a stale ready report doesn't let samples through");
  // Two more distinct failures exhaust the recoveries.
  model.playbackError(next);
  await clock.advance(0);
  model.playbackError(model.source!.key);
  assert.deepEqual(model.phase, { kind: "failed", failure: "playback" });
});

test("replaced content stops the old media and resets progress and resume before authorizing again", async () => {
  const service = new ScriptedService();
  const reauthorized = deferred<PlaybackResult<Material>>();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000), "https://stream.example/old.m3u8")), reauthorized.promise];
  service.sessions = [ok(trackedSession(SESSION, 0, 600)), fail({ kind: "network" })];
  service.checkpoints = [receipt(5, false, 5), fail({ kind: "progress", reason: "content_changed" })];
  const { model, clock, surface } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 5);
  await clock.advance(0);
  assert.equal(model.progress?.watchedSeconds, 5);
  await playFor(model, clock, 5);
  await clock.advance(0);
  assert.equal(model.source, null, "old media stopped while authorizing");
  assert.equal(model.playing, false);
  assert.equal(surface.commands.at(-1), "pause");
  assert.equal(model.progress, null);
  assert.equal(model.position, 0);
  assert.equal(model.phase.kind, "loading");
  reauthorized.resolve(ok(streamMaterial(at(15 * 60_000), "https://stream.example/new.m3u8")));
  await clock.advance(0);
  const reloaded = (model as { source: PlayerSource | null }).source;
  assert.equal(reloaded?.startAt, 0, "the new video doesn't start at the old position");
  assert.equal(model.duration, null);
});

test("leaving: no navigation after a refusal during the save, after closing, or for a double tap", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const save = deferred<ReturnType<typeof receipt>>();
  service.checkpoints = [save.promise, receipt(3)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 3);
  const first = model.leave(3_000);
  const second = model.leave(3_000);
  save.resolve(receipt(3));
  assert.equal(await first, true);
  assert.equal(await second, false, "double tap");
  assert.equal(await model.leave(3_000), false, "still moving away");
  await clock.advance(1_000);
  assert.equal(await model.leave(3_000), true, "the owner stayed; navigation works again");
  model.close();
  assert.equal(await model.leave(3_000), false, "unmounted");

  const refusing = new ScriptedService();
  refusing.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  refusing.sessions = [ok(trackedSession(SESSION, 0, 600))];
  refusing.checkpoints = [fail({ kind: "access_required" })];
  const other = setup(refusing);
  other.model.start();
  await other.clock.advance(0);
  await playFor(other.model, other.clock, 3);
  assert.equal(await other.model.leave(3_000), false);
  assert.equal(other.model.phase.kind, "refused");
});

test("the ending doesn't offer auto-advance when the final save is refused or the player closes", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 596, 600))];
  service.checkpoints = [fail({ kind: "order_required" })];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  model.seekTo(598);
  await playFor(model, clock, 2);
  assert.equal(await model.playbackEnded(), false);

  const closing = new ScriptedService();
  closing.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  closing.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const save = deferred<ReturnType<typeof receipt>>();
  closing.checkpoints = [save.promise];
  const other = setup(closing);
  other.model.start();
  await other.clock.advance(0);
  await playFor(other.model, other.clock, 2);
  const ended = other.model.playbackEnded();
  other.model.close();
  save.resolve(receipt(2));
  assert.equal(await ended, false);
});

test("a YouTube player error mounts the embed again at the position", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(youtube(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  service.checkpoints = [receipt(1)];
  const { model, clock } = setup(service);
  model.start();
  await clock.advance(0);
  await playFor(model, clock, 12);
  const key = model.source!.key;
  model.playbackError(key);
  await clock.advance(0);
  assert.notEqual(model.source?.key, key);
  assert.equal(model.source?.startAt, 12);
  assert.equal(model.source?.autoplay, true);
});
