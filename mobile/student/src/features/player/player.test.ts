import assert from "node:assert/strict";
import { test } from "node:test";

import type { Material, PlaybackRefusal, PlaybackResult } from "../../api/studentPlayback.ts";
import { AccountScope } from "../../core/scope.ts";
import { formatTime, refusalMessage, spokenTime } from "./messages.ts";
import { autoAdvanceTarget, type PlayerNeighbor } from "./neighbors.ts";
import {
  CENTER_PLAY_BUTTON_SIZE,
  CENTER_PLAY_GLYPH_OPTICAL_OFFSET_X,
  CENTER_PLAY_OPTICAL_OFFSET_X,
  CONTROLS_AUTO_HIDE_MS,
  CONTROLS_BOTTOM_PADDING,
  CONTROLS_OVERLAY_PADDING_TOP,
  DEFAULT_VIDEO_ASPECT,
  MIN_TAP_TARGET,
  SEEK_BAR_HIT_HEIGHT,
  SEEK_BAR_TOOLBAR_OFFSET,
  SEEK_BAR_TRACK_CENTER_Y,
  SKIP_CONTROL_GAP,
  SKIP_CONTROL_OUTER_GAP,
  SKIP_CONTROL_WIDTH,
  TOOLBAR_CONTROL_GAP,
  TOOLBAR_PLAY_GLYPH_OPTICAL_OFFSET_X,
  centerPlayButtonFrame,
  fitVideoStage,
  isLowResRoundedHlsTrack,
  isNear16x9,
  isRounded16x9HlsTrack,
  nextControlsVisibleOnVideoTap,
  normalizeVideoSize,
  opticalCenterPlayButtonStyle,
  opticalCenterPlayGlyphStyle,
  opticalToolbarPlayGlyphStyle,
  pickVideoTrackSize,
  posterResizeMode,
  resolveControlsVisible,
  resolveStageVideoSize,
  resolveVideoSurfaceFrame,
  shouldAutoHideControls,
  shouldShowPoster,
  skipControlHitSlop,
  streamContentFit,
  toolbarControlHitSlop,
} from "./playerLayout.ts";
import { CHECKPOINT_INTERVAL_MS, PlayerModel, RENEW_LEAD_MS, type PlayerProgress, type PlayerSource, type PlayerSurface } from "./playerModel.ts";
import { PlaybackPreferences, playbackPreferencesFor, speedLabel } from "./preferences.ts";
import { createStreamSurfaceController, type StreamPlayerLike } from "./streamControl.ts";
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

test("fitVideoStage fills width at the video aspect ratio and clamps tall videos without overflow", () => {
  const fallback = fitVideoStage(390, 844, null);
  assert.equal(fallback.width, 390);
  assert.equal(fallback.aspectRatio, DEFAULT_VIDEO_ASPECT);
  assert.equal(fallback.height, Math.round(390 / (16 / 9)));
  assert.equal(fallback.clamped, false);

  const fourByThree = fitVideoStage(390, 844, { width: 1200, height: 900 });
  assert.equal(fourByThree.width, 390);
  assert.equal(fourByThree.height, 293);
  assert.equal(fourByThree.clamped, false);

  const portrait = fitVideoStage(390, 844, { width: 1080, height: 1920 });
  assert.equal(portrait.width, 390);
  assert.equal(portrait.clamped, true);
  assert.ok(portrait.height <= Math.floor(844 * 0.55));

  assert.equal(normalizeVideoSize({ width: 0, height: 100 }), null);
  assert.equal(normalizeVideoSize({ width: 1920, height: Number.NaN }), null);
  assert.deepEqual(normalizeVideoSize({ width: 1920, height: 1080 }), { width: 1920, height: 1080 });
});

test("pickVideoTrackSize prefers active track and highest-resolution fallback; posterResizeMode avoids sidebars on unclamped stages", () => {
  assert.deepEqual(
    pickVideoTrackSize(
      { width: 1280, height: 720 },
      [{ width: 320, height: 192 }, { width: 1920, height: 1080 }],
    ),
    { width: 1280, height: 720 },
  );
  assert.deepEqual(
    pickVideoTrackSize(
      null,
      [{ width: 0, height: 0 }, { width: 320, height: 192 }, { width: 1920, height: 1080 }, { width: 640, height: 360 }],
    ),
    { width: 1920, height: 1080 },
  );
  assert.equal(pickVideoTrackSize(null, [{ width: 0, height: 0 }, null]), null);

  const landscapeStage = fitVideoStage(390, 844, { width: 1920, height: 1080 });
  const portraitStage = fitVideoStage(390, 844, { width: 1080, height: 1920 });
  assert.equal(posterResizeMode(landscapeStage), "cover");
  assert.equal(posterResizeMode(portraitStage), "contain");

  assert.equal(streamContentFit(landscapeStage, false), "cover");
  assert.equal(streamContentFit(fitVideoStage(390, 844, null), false), "cover");
  assert.equal(streamContentFit(portraitStage, false), "contain");
  assert.equal(streamContentFit(landscapeStage, true), "contain");
  assert.equal(streamContentFit(portraitStage, true), "contain");
});

test("resolveVideoSurfaceFrame and centerPlayButtonFrame optically center with a subtle left offset accounting for insets", () => {
  // Subtle consistent left offset from mathematical center (negative X, bounded to -5/-6pt).
  assert.ok(CENTER_PLAY_OPTICAL_OFFSET_X <= -5 && CENTER_PLAY_OPTICAL_OFFSET_X >= -6);
  assert.deepEqual(opticalCenterPlayButtonStyle(), { transform: [{ translateX: CENTER_PLAY_OPTICAL_OFFSET_X }] });
  assert.deepEqual(opticalCenterPlayButtonStyle(-2), { transform: [{ translateX: -2 }] });
  assert.equal(CENTER_PLAY_GLYPH_OPTICAL_OFFSET_X, 1);
  assert.deepEqual(opticalCenterPlayGlyphStyle(), { transform: [{ translateX: CENTER_PLAY_GLYPH_OPTICAL_OFFSET_X }] });
  assert.deepEqual(opticalCenterPlayGlyphStyle(0), { transform: [{ translateX: 0 }] });
  assert.ok(TOOLBAR_PLAY_GLYPH_OPTICAL_OFFSET_X < 0 && TOOLBAR_PLAY_GLYPH_OPTICAL_OFFSET_X >= -1);
  assert.deepEqual(opticalToolbarPlayGlyphStyle(), { transform: [{ translateX: TOOLBAR_PLAY_GLYPH_OPTICAL_OFFSET_X }] });
  assert.deepEqual(opticalToolbarPlayGlyphStyle(0), { transform: [{ translateX: 0 }] });
  const netGlyphOffsetX = CENTER_PLAY_OPTICAL_OFFSET_X + CENTER_PLAY_GLYPH_OPTICAL_OFFSET_X;
  assert.ok(netGlyphOffsetX <= -5 && netGlyphOffsetX >= -6);

  const landscapeStage = fitVideoStage(390, 844, { width: 1920, height: 1080 });
  const landscapeFrame = resolveVideoSurfaceFrame(390, landscapeStage.height, landscapeStage);
  assert.deepEqual(landscapeFrame, { x: 0, y: 0, width: 390, height: landscapeStage.height });

  const landscapeButton = centerPlayButtonFrame(landscapeFrame);
  assert.equal(landscapeButton.width, CENTER_PLAY_BUTTON_SIZE);
  assert.equal(landscapeButton.height, CENTER_PLAY_BUTTON_SIZE);
  assert.equal(landscapeButton.left + landscapeButton.width / 2, 195 + CENTER_PLAY_OPTICAL_OFFSET_X);
  assert.equal(landscapeButton.top + landscapeButton.height / 2, landscapeStage.height / 2);

  // Asymmetric stage/overlay insets shift the rendered video surface and optically centered play button accordingly.
  const insetFrame = resolveVideoSurfaceFrame(390, 260, landscapeStage, { top: 20, bottom: 40, left: 10, right: 30 });
  assert.deepEqual(insetFrame, { x: 10, y: 20, width: 350, height: 200 });
  const insetButton = centerPlayButtonFrame(insetFrame);
  assert.equal(insetButton.left + insetButton.width / 2, 10 + 350 / 2 + CENTER_PLAY_OPTICAL_OFFSET_X);
  assert.equal(insetButton.top + insetButton.height / 2, 20 + 200 / 2);

  // Clamped portrait video uses contain fit: pillarboxed horizontally inside the stage.
  const portraitStage = fitVideoStage(390, 844, { width: 1080, height: 1920 });
  const portraitFrame = resolveVideoSurfaceFrame(390, portraitStage.height, portraitStage);
  assert.equal(portraitFrame.height, portraitStage.height);
  assert.ok(portraitFrame.width < 390);
  assert.ok(Math.abs(portraitFrame.x - (390 - portraitFrame.width) / 2) < 0.01);
  const portraitButton = centerPlayButtonFrame(portraitFrame);
  assert.ok(Math.abs(portraitButton.left + portraitButton.width / 2 - (195 + CENTER_PLAY_OPTICAL_OFFSET_X)) < 0.01);
  assert.ok(Math.abs(portraitButton.top + portraitButton.height / 2 - portraitStage.height / 2) < 0.01);

  // Falls back to stageLayout when surface measurements have not arrived yet.
  const fallbackFrame = resolveVideoSurfaceFrame(0, 0, landscapeStage);
  assert.deepEqual(fallbackFrame, { x: 0, y: 0, width: 390, height: landscapeStage.height });
});

test("overlaid controls spacing keeps the progress bar lower and tightened toward the toolbar without hit-box overlap", () => {
  assert.ok(CONTROLS_OVERLAY_PADDING_TOP > 16);
  assert.ok(CONTROLS_BOTTOM_PADDING >= 4 && CONTROLS_BOTTOM_PADDING < 8);
  assert.ok(SEEK_BAR_HIT_HEIGHT >= 24 && SEEK_BAR_HIT_HEIGHT < 32);
  // Zero negative margin ensures SeekBar and controlRow hit boxes do not overlap.
  assert.equal(SEEK_BAR_TOOLBAR_OFFSET, 0);
  // Track center sits below the hit-box midpoint to preserve the tightened 10pt center-to-toolbar spacing.
  assert.ok(SEEK_BAR_TRACK_CENTER_Y > SEEK_BAR_HIT_HEIGHT / 2);
  assert.equal(SEEK_BAR_HIT_HEIGHT - SEEK_BAR_TRACK_CENTER_Y, 10);
  // Scrub-scaled thumb (14 * 1.25 = 17.5 -> radius 8.75) stays completely inside the hit box.
  assert.ok(SEEK_BAR_TRACK_CENTER_Y - 8.75 >= 0);
  assert.ok(SEEK_BAR_TRACK_CENTER_Y + 8.75 <= SEEK_BAR_HIT_HEIGHT);
});

test("shouldShowPoster keeps the poster visible at 0:00 until playback starts with a playable frame and hides on resume", () => {
  const url = "https://stream.example/poster.jpg";
  // Visible at 0:00 before playback starts, even if expo-video fires onFirstFrameRender immediately for a paused frame.
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 0, playing: false, playbackStarted: false, firstFrameRendered: false }), true);
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 0, playing: false, playbackStarted: false, firstFrameRendered: true }), true);
  // Still visible at 0:00 if playback just started before a playable frame has rendered.
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 0, playing: true, playbackStarted: true, firstFrameRendered: false }), true);
  // Hidden once playback starts and a playable frame is rendered, and stays hidden if paused/sought back to 0:00.
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 0, playing: true, playbackStarted: false, firstFrameRendered: true }), false);
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 0, playing: true, playbackStarted: true, firstFrameRendered: true }), false);
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 0, playing: false, playbackStarted: true, firstFrameRendered: true }), false);
  // Hidden for resumed playback or once playback progresses past 0:00.
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 12.5, playing: false, playbackStarted: false, firstFrameRendered: false }), false);
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 12.5, playing: false, playbackStarted: false, firstFrameRendered: true }), false);
  assert.equal(shouldShowPoster({ thumbnailUrl: url, position: 12.5, playing: true, playbackStarted: true, firstFrameRendered: false }), false);
  // Hidden when no valid poster URL is present.
  assert.equal(shouldShowPoster({ thumbnailUrl: "", position: 0, playing: false, playbackStarted: false, firstFrameRendered: false }), false);
  assert.equal(shouldShowPoster({ thumbnailUrl: "   ", position: 0, playing: false, playbackStarted: false, firstFrameRendered: false }), false);
  assert.equal(shouldShowPoster({ thumbnailUrl: null, position: 0, playing: false, playbackStarted: false, firstFrameRendered: false }), false);
  assert.equal(shouldShowPoster({ thumbnailUrl: undefined, position: 0, playing: false, playbackStarted: false, firstFrameRendered: false }), false);
});

test("resolveStageVideoSize ignores portrait poster and low-res rounded HLS tracks until real stable track dimensions arrive", () => {
  // iPhone viewport (402x874): before HLS track dimensions arrive, portrait poster must not jump stage from 226pt to 480pt.
  const beforeTrack = resolveStageVideoSize({
    trackSize: null,
    posterSize: { width: 1080, height: 1920 },
    hasStreamSource: true,
  });
  assert.equal(beforeTrack, null);
  const initialStage = fitVideoStage(402, 874, beforeTrack);
  assert.equal(initialStage.height, 226);
  assert.equal(initialStage.clamped, false);

  // Initial low-resolution macroblock-rounded HLS variants (320x184, 480x272) must not wobble the stage to 231pt or 228pt.
  for (const rounded of [
    { width: 320, height: 184 },
    { width: 320, height: 192 },
    { width: 480, height: 272 },
    { width: 640, height: 368 },
  ]) {
    assert.equal(isLowResRoundedHlsTrack(rounded), true);
    const duringLowRes = resolveStageVideoSize({
      trackSize: rounded,
      posterSize: { width: 1080, height: 1920 },
      hasStreamSource: true,
    });
    assert.equal(duringLowRes, null);
    assert.equal(fitVideoStage(402, 874, duringLowRes).height, 226);
    assert.equal(pickVideoTrackSize(rounded, [rounded]), null);
  }

  // When availableVideoTracks already includes a stable high-res track, pickVideoTrackSize prefers it over 320x184 active track.
  assert.deepEqual(
    pickVideoTrackSize(
      { width: 320, height: 184 },
      [{ width: 320, height: 184 }, { width: 480, height: 272 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }],
    ),
    { width: 1920, height: 1080 },
  );

  // Once real stable track dimensions arrive, the stage sizes directly to them without wobble or portrait poster jump.
  const afterStableTrack = resolveStageVideoSize({
    trackSize: { width: 1280, height: 720 },
    posterSize: { width: 1080, height: 1920 },
    hasStreamSource: true,
  });
  assert.deepEqual(afterStableTrack, { width: 1280, height: 720 });
  const settledStage = fitVideoStage(402, 874, afterStableTrack);
  assert.equal(settledStage.height, 226);
  assert.equal(settledStage.clamped, false);

  // Genuine non-16:9 stream tracks (such as 4:3 or portrait) are not filtered out as rounded 16:9.
  assert.equal(isLowResRoundedHlsTrack({ width: 1200, height: 900 }), false);
  assert.equal(isLowResRoundedHlsTrack({ width: 1080, height: 1920 }), false);
  assert.equal(isLowResRoundedHlsTrack({ width: 640, height: 480 }), false);
  assert.deepEqual(
    resolveStageVideoSize({
      trackSize: { width: 1200, height: 900 },
      posterSize: { width: 1080, height: 1920 },
      hasStreamSource: true,
    }),
    { width: 1200, height: 900 },
  );

  // Non-stream sources may still use valid poster dimensions when no track size exists.
  assert.deepEqual(
    resolveStageVideoSize({
      trackSize: null,
      posterSize: { width: 1200, height: 900 },
      hasStreamSource: false,
    }),
    { width: 1200, height: 900 },
  );
});

test("848x480 and near-16:9 macroblock-rounded HLS variants stay at a stable 16:9 stage without 226pt/228pt wobble", () => {
  // 848x480 exceeds the 640px low-res filter but is a macroblock-rounded 16:9 variant (~1.7667).
  const variant848 = { width: 848, height: 480 };
  assert.equal(isNear16x9(variant848), true);
  assert.equal(isRounded16x9HlsTrack(variant848), true);
  assert.equal(pickVideoTrackSize(variant848, [variant848]), null);
  assert.deepEqual(
    pickVideoTrackSize(variant848, [{ width: 320, height: 184 }, variant848, { width: 1280, height: 720 }, { width: 1920, height: 1080 }]),
    { width: 1920, height: 1080 },
  );
  assert.equal(
    resolveStageVideoSize({
      trackSize: variant848,
      posterSize: { width: 1080, height: 1920 },
      hasStreamSource: true,
    }),
    null,
  );

  // Even if passed directly to fitVideoStage, 848x480 and other near-16:9 variants normalize to exact 16:9 (226pt at 402pt width, not 228pt).
  for (const near16x9 of [
    { width: 848, height: 480 },
    { width: 852, height: 480 },
    { width: 854, height: 480 },
    { width: 960, height: 544 },
    { width: 1920, height: 1088 },
    { width: 480, height: 272 },
    { width: 640, height: 368 },
    { width: 320, height: 184 },
  ]) {
    assert.equal(isNear16x9(near16x9), true);
    assert.equal(isRounded16x9HlsTrack(near16x9), true);
    const stage = fitVideoStage(402, 874, near16x9);
    assert.equal(stage.aspectRatio, DEFAULT_VIDEO_ASPECT);
    assert.equal(stage.height, 226);
    assert.equal(stage.clamped, false);
    assert.equal(streamContentFit(stage, false), "cover");
    assert.equal(streamContentFit(stage, true), "contain");
  }

  // Exact 16:9 tracks are recognized as near-16:9 but not flagged as rounded HLS variants.
  for (const exact16x9 of [
    { width: 640, height: 360 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
  ]) {
    assert.equal(isNear16x9(exact16x9), true);
    assert.equal(isRounded16x9HlsTrack(exact16x9), false);
    const stage = fitVideoStage(402, 874, exact16x9);
    assert.equal(stage.aspectRatio, DEFAULT_VIDEO_ASPECT);
    assert.equal(stage.height, 226);
  }

  // Full ABR lifecycle across 320x184 -> 848x480 -> 1280x720 -> 848x480 -> 1920x1080 never wobbles off 226pt.
  const abrSequence = [
    null,
    { width: 320, height: 184 },
    { width: 480, height: 272 },
    { width: 848, height: 480 },
    { width: 1280, height: 720 },
    { width: 848, height: 480 },
    { width: 1920, height: 1080 },
  ];
  for (const track of abrSequence) {
    const picked = pickVideoTrackSize(track, track ? [track] : []);
    const stageVideoSize = resolveStageVideoSize({ trackSize: picked, hasStreamSource: true });
    assert.equal(fitVideoStage(402, 874, stageVideoSize).height, 226);
  }

  // Deliberate non-16:9 formats are preserved without normalization.
  for (const non16x9 of [
    { width: 1080, height: 1920 }, // 9:16 portrait
    { width: 360, height: 640 },   // low-res portrait
    { width: 1200, height: 900 },  // 4:3
    { width: 640, height: 480 },   // 4:3 SD
    { width: 1920, height: 1200 }, // 16:10
    { width: 1080, height: 1080 }, // 1:1 square
    { width: 1998, height: 1080 }, // 1.85:1 cinema
    { width: 2560, height: 1080 }, // 21:9 ultrawide
  ]) {
    assert.equal(isNear16x9(non16x9), false);
    assert.equal(isRounded16x9HlsTrack(non16x9), false);
    assert.deepEqual(pickVideoTrackSize(non16x9, [non16x9]), non16x9);
    assert.deepEqual(
      resolveStageVideoSize({ trackSize: non16x9, hasStreamSource: true }),
      non16x9,
    );
    const stage = fitVideoStage(390, 844, non16x9);
    assert.equal(stage.aspectRatio, non16x9.width / non16x9.height);
  }
});

test("toolbarControlHitSlop keeps Speed and Full screen 44pt targets without overlapping SeekBar or each other", () => {
  const speedSlop = toolbarControlHitSlop({
    controlWidth: MIN_TAP_TARGET,
    controlHeight: MIN_TAP_TARGET,
    minTapTarget: MIN_TAP_TARGET,
  });
  const fullscreenSlop = toolbarControlHitSlop({
    controlWidth: MIN_TAP_TARGET,
    controlHeight: MIN_TAP_TARGET,
    minTapTarget: MIN_TAP_TARGET,
  });

  // Zero vertical slop ensures SeekBar taps directly above the toolbar never trigger Speed or Full screen.
  assert.equal(SEEK_BAR_TOOLBAR_OFFSET, 0);
  assert.equal(speedSlop.top, 0);
  assert.equal(speedSlop.bottom, 0);
  assert.equal(fullscreenSlop.top, 0);
  assert.equal(fullscreenSlop.bottom, 0);

  // Zero horizontal overlap between adjacent Speed and Full screen buttons across the toolbar gap.
  assert.ok(speedSlop.right + fullscreenSlop.left <= TOOLBAR_CONTROL_GAP);
  assert.equal(speedSlop.right, 0);
  assert.equal(fullscreenSlop.left, 0);

  // Both controls maintain full 44x44pt accessible hit targets.
  assert.ok(MIN_TAP_TARGET + speedSlop.left + speedSlop.right >= MIN_TAP_TARGET);
  assert.ok(MIN_TAP_TARGET + speedSlop.top + speedSlop.bottom >= MIN_TAP_TARGET);
  assert.ok(MIN_TAP_TARGET + fullscreenSlop.left + fullscreenSlop.right >= MIN_TAP_TARGET);
  assert.ok(MIN_TAP_TARGET + fullscreenSlop.top + fullscreenSlop.bottom >= MIN_TAP_TARGET);
});

test("skipControlHitSlop removes inner overlap between -10 and +10 while preserving 44pt targets", () => {
  const back = skipControlHitSlop("backward");
  const forward = skipControlHitSlop("forward");

  // No horizontal overlap across the inner gap between -10 and +10.
  assert.ok(back.right + forward.left <= SKIP_CONTROL_GAP);
  // No horizontal overlap with the adjacent play button across the outer gap.
  assert.ok(back.left < SKIP_CONTROL_OUTER_GAP);
  assert.ok(forward.right < SKIP_CONTROL_OUTER_GAP);
  // No vertical hitSlop extending into SeekBar (button height is already MIN_TAP_TARGET).
  assert.equal(back.top, 0);
  assert.equal(back.bottom, 0);
  assert.equal(forward.top, 0);
  assert.equal(forward.bottom, 0);
  // Both skip buttons reach the full 44pt horizontal target.
  assert.equal(SKIP_CONTROL_WIDTH + back.left + back.right, MIN_TAP_TARGET);
  assert.equal(SKIP_CONTROL_WIDTH + forward.left + forward.right, MIN_TAP_TARGET);

  // Tighter outer gap clamps outward expansion to avoid overlapping adjacent controls.
  const tightBack = skipControlHitSlop("backward", { outerGap: 4 });
  const tightForward = skipControlHitSlop("forward", { outerGap: 4 });
  assert.equal(tightBack.left, 3);
  assert.equal(tightBack.right, 1);
  assert.equal(tightForward.left, 1);
  assert.equal(tightForward.right, 3);
  assert.ok(tightBack.right + tightForward.left <= SKIP_CONTROL_GAP);
});

test("overlaid controls auto-hide while playing, reveal on tap, stay available while paused or with screen readers", () => {
  assert.ok(CONTROLS_AUTO_HIDE_MS >= 2500 && CONTROLS_AUTO_HIDE_MS <= 5000);
  assert.ok(SKIP_CONTROL_WIDTH <= 40);
  assert.ok(SKIP_CONTROL_GAP <= 4);

  // Not ready -> hidden, no timer.
  assert.equal(resolveControlsVisible({ isStreamReady: false, playing: false, controlsVisible: true }), false);
  assert.equal(shouldAutoHideControls({ isStreamReady: false, playing: true, controlsVisible: true }), false);

  // Paused -> always visible, never auto-hides.
  assert.equal(resolveControlsVisible({ isStreamReady: true, playing: false, controlsVisible: false }), true);
  assert.equal(shouldAutoHideControls({ isStreamReady: true, playing: false, controlsVisible: true }), false);
  assert.equal(nextControlsVisibleOnVideoTap(false, true), true);
  assert.equal(nextControlsVisibleOnVideoTap(false, false), true);

  // Playing -> follows visibility state, auto-hides when visible and idle, toggles on tap.
  assert.equal(resolveControlsVisible({ isStreamReady: true, playing: true, controlsVisible: true }), true);
  assert.equal(resolveControlsVisible({ isStreamReady: true, playing: true, controlsVisible: false }), false);
  assert.equal(shouldAutoHideControls({ isStreamReady: true, playing: true, controlsVisible: true }), true);
  assert.equal(shouldAutoHideControls({ isStreamReady: true, playing: true, controlsVisible: false }), false);
  assert.equal(nextControlsVisibleOnVideoTap(true, false), true);
  assert.equal(nextControlsVisibleOnVideoTap(true, true), false);

  // Scrubbing pauses auto-hide; screen reader keeps controls always visible and disables auto-hide.
  assert.equal(shouldAutoHideControls({ isStreamReady: true, playing: true, controlsVisible: true, scrubbing: true }), false);
  assert.equal(resolveControlsVisible({ isStreamReady: true, playing: true, controlsVisible: false, screenReaderEnabled: true }), true);
  assert.equal(shouldAutoHideControls({ isStreamReady: true, playing: true, controlsVisible: true, screenReaderEnabled: true }), false);
});

/**
 * Simulates iOS `expo-video` / `AVPlayer`, where assigning a nonzero `playbackRate` immediately
 * sets `AVPlayer.rate`, starts playback, and emits `playingChange(true)` even if `pause()` runs
 * right afterward.
 */
class FakeIosStreamPlayer implements StreamPlayerLike {
  playing = false;
  currentTime = 0;
  private rate = 1;
  readonly events: string[] = [];
  readonly playingChanges: boolean[] = [];
  onPlayingChange?: (isPlaying: boolean) => void;

  get playbackRate(): number {
    return this.rate;
  }

  set playbackRate(value: number) {
    this.events.push(`setRate:${value}`);
    this.rate = value;
    if (value > 0 && !this.playing) {
      this.playing = true;
      this.playingChanges.push(true);
      this.onPlayingChange?.(true);
    }
  }

  play(): void {
    this.events.push("play");
    if (!this.playing) {
      this.playing = true;
      this.playingChanges.push(true);
      this.onPlayingChange?.(true);
    }
  }

  pause(): void {
    this.events.push("pause");
    if (this.playing) {
      this.playing = false;
      this.playingChanges.push(false);
      this.onPlayingChange?.(false);
    }
  }
}

test("stream surface paused setup at 0:00 never assigns playbackRate or starts iOS playback, keeping the poster visible until user play", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const clock = new ManualClock();
  const scope = new AccountScope("student");
  const preferences = new PlaybackPreferences();
  const model = new PlayerModel({
    service,
    scope,
    item: { academyId: ACADEMY, lessonId: LESSON, itemId: ITEM, title: "Centripetal acceleration" },
    preferences,
    clock,
  });

  const player = new FakeIosStreamPlayer();
  const controller = createStreamSurfaceController(player, model);
  let playbackStarted = false;
  player.onPlayingChange = (isPlaying) => {
    controller.handlePlayingChange(isPlaying);
    if (model.playing) playbackStarted = true;
  };

  model.attach(controller.surface);
  model.start();
  await clock.advance(0);
  const source = model.source!;
  assert.equal(source.startAt, 0);
  assert.equal(source.autoplay, false);

  const applied = controller.applyPendingStart({ key: source.key, startAt: source.startAt, autoplay: source.autoplay }, source.key);
  assert.equal(applied, true);

  // Initial paused setup never touches playbackRate and never emits playingChange(true).
  assert.deepEqual(player.playingChanges, []);
  assert.equal(player.events.some((event) => event.startsWith("setRate:")), false);
  assert.equal(model.playing, false);
  assert.equal(playbackStarted, false);

  // Even after iOS fires onFirstFrameRender immediately for the paused item, the poster stays visible at 0:00.
  const posterUrl = "https://stream.example/poster.jpg";
  assert.equal(
    shouldShowPoster({
      thumbnailUrl: posterUrl,
      position: model.position,
      playing: model.playing,
      playbackStarted,
      firstFrameRendered: true,
    }),
    true,
  );

  // Changing speed while paused at 0:00 also never starts playback or dismisses the poster.
  model.cycleSpeed();
  assert.equal(model.speed, 1.25);
  assert.deepEqual(player.playingChanges, []);
  assert.equal(player.events.some((event) => event.startsWith("setRate:")), false);
  assert.equal(model.playing, false);
  assert.equal(playbackStarted, false);
  assert.equal(
    shouldShowPoster({
      thumbnailUrl: posterUrl,
      position: model.position,
      playing: model.playing,
      playbackStarted,
      firstFrameRendered: true,
    }),
    true,
  );

  // Explicit user Play starts playback, applies the deferred 1.25x speed, and hides the poster.
  model.togglePlay();
  assert.deepEqual(player.playingChanges, [true]);
  assert.equal(model.playing, true);
  assert.equal(playbackStarted, true);
  assert.equal(player.playbackRate, 1.25);
  assert.equal(
    shouldShowPoster({
      thumbnailUrl: posterUrl,
      position: model.position,
      playing: model.playing,
      playbackStarted,
      firstFrameRendered: true,
    }),
    false,
  );

  // Speed changes during active playback apply immediately without pausing.
  model.cycleSpeed();
  assert.equal(model.speed, 1.5);
  assert.equal(player.playbackRate, 1.5);
  assert.equal(model.playing, true);
});

test("stream surface preserves resumed position >0, autoplay with saved speed, and native fullscreen play rate sync", async () => {
  // 1. Resumed playback (startAt > 0, autoplay: false): seeks without starting playback, poster stays hidden because position > 0.
  {
    const service = new ScriptedService();
    service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
    service.sessions = [ok(trackedSession(SESSION, 120, 600))];
    const clock = new ManualClock();
    const scope = new AccountScope("student");
    const preferences = new PlaybackPreferences();
    preferences.cycleSpeed(); // 1.25x saved preference
    const model = new PlayerModel({
      service,
      scope,
      item: { academyId: ACADEMY, lessonId: LESSON, itemId: ITEM, title: "Centripetal acceleration" },
      preferences,
      clock,
    });
    const player = new FakeIosStreamPlayer();
    const controller = createStreamSurfaceController(player, model);
    player.onPlayingChange = (isPlaying) => controller.handlePlayingChange(isPlaying);

    model.attach(controller.surface);
    model.start();
    await clock.advance(0);
    const source = model.source!;
    assert.equal(source.startAt, 120);
    assert.equal(source.autoplay, false);

    controller.applyPendingStart({ key: source.key, startAt: source.startAt, autoplay: source.autoplay }, source.key);
    assert.equal(player.currentTime, 120);
    assert.deepEqual(player.playingChanges, []);
    assert.equal(model.playing, false);
    assert.equal(
      shouldShowPoster({
        thumbnailUrl: "https://stream.example/poster.jpg",
        position: model.position,
        playing: model.playing,
        playbackStarted: false,
        firstFrameRendered: true,
      }),
      false,
    );

    // Native fullscreen play (bypassing surface.play) flushes the deferred 1.25x speed.
    player.play();
    assert.equal(model.playing, true);
    assert.equal(player.playbackRate, 1.25);
  }

  // 2. Autoplay (autoplay: true): starts playback immediately and applies saved speed.
  {
    const service = new ScriptedService();
    service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
    service.sessions = [ok(trackedSession(SESSION, 0, 600))];
    const clock = new ManualClock();
    const scope = new AccountScope("student");
    const preferences = new PlaybackPreferences();
    preferences.cycleSpeed(); // 1.25x
    preferences.cycleSpeed(); // 1.5x
    const model = new PlayerModel({
      service,
      scope,
      item: { academyId: ACADEMY, lessonId: LESSON, itemId: ITEM, title: "Centripetal acceleration" },
      preferences,
      clock,
    });
    const player = new FakeIosStreamPlayer();
    const controller = createStreamSurfaceController(player, model);
    player.onPlayingChange = (isPlaying) => controller.handlePlayingChange(isPlaying);

    model.attach(controller.surface);
    model.start(true);
    await clock.advance(0);
    const source = model.source!;
    assert.equal(source.autoplay, true);

    controller.applyPendingStart({ key: source.key, startAt: source.startAt, autoplay: source.autoplay }, source.key);
    assert.equal(model.playing, true);
    assert.equal(player.playbackRate, 1.5);
    assert.deepEqual(player.playingChanges, [true]);
  }
});

test("timeUpdate notifies fine-grained position subscribers without triggering coarse screen re-renders", async () => {
  const service = new ScriptedService();
  service.authorizations = [ok(streamMaterial(at(15 * 60_000)))];
  service.sessions = [ok(trackedSession(SESSION, 0, 600))];
  const clock = new ManualClock();
  const scope = new AccountScope("student");
  const model = new PlayerModel({
    service,
    scope,
    item: { academyId: ACADEMY, lessonId: LESSON, itemId: ITEM, title: "Motion" },
    preferences: new PlaybackPreferences(),
    clock,
  });
  model.start();
  await clock.advance(0);
  const source = model.source!;
  model.sourceReady(source.key);
  model.playingChanged(true);

  let coarseCount = 0;
  let positionCount = 0;
  model.subscribe(() => {
    coarseCount += 1;
  });
  model.subscribePosition(() => {
    positionCount += 1;
  });

  await clock.advance(500);
  model.timeUpdate(0.5, true);
  await clock.advance(500);
  model.timeUpdate(1.0, true);
  await clock.advance(500);
  model.timeUpdate(1.5, true);

  assert.equal(positionCount, 3);
  assert.equal(coarseCount, 0);
  assert.equal(model.position, 1.5);
  scope.end();
});
