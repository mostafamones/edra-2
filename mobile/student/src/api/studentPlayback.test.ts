import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient } from "./client.ts";
import { ApiPlaybackService, decodeMaterial, decodeProgressSession, isRefusal, playbackFailureOf, validCheckpoint } from "./studentPlayback.ts";

const ORIGIN = "https://learn.edra.example";
const ACADEMY = "8f1d2c3b-1111-4222-8333-444455556666";
const LESSON = "1b7a4e1c-2222-4333-8444-555566667777";
const ITEM = "2b7a4e1c-2222-4333-8444-555566667777";
const SESSION = "3b7a4e1c-2222-4333-8444-555566667777";
const BASE = `${ORIGIN}/api/v1/student/academies/${ACADEMY}/lessons/${LESSON}`;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const failure = (status: number, code: string, details?: unknown, headers: Record<string, string> = {}) =>
  json(status, { error: { code, message: "Server message", request_id: "req", details } }, headers);

const stream = {
  item_id: ITEM,
  kind: "video",
  source: "stream",
  stream_url: "https://stream.mux.com/abc.m3u8?token=signed",
  thumbnail_url: "https://image.mux.com/abc/thumbnail.webp?token=signed",
  storyboard_url: "https://image.mux.com/abc/storyboard.vtt?token=signed",
  expires_at: "2026-12-16T10:15:00.000Z",
};

type Call = { url: string; init: RequestInit };

function setup(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => "token" },
    fetch: async (url, init) => {
      const call = { url, init };
      calls.push(call);
      return respond(call);
    },
    newId: () => "00000000-0000-4000-8000-000000000000",
  });
  const scope = new AccountScope("student");
  const lesson = { scope, academyId: ACADEMY, lessonId: LESSON };
  return { service: new ApiPlaybackService(api), calls, scope, lesson };
}

test("authorization posts without a body or idempotency key and decodes each material kind", async () => {
  const { service, calls, lesson } = setup(() => json(200, stream));
  const result = await service.authorize(lesson, ITEM);
  assert.deepEqual(result, {
    ok: true,
    value: {
      itemId: ITEM,
      kind: "video",
      source: "stream",
      streamUrl: stream.stream_url,
      thumbnailUrl: stream.thumbnail_url,
      storyboardUrl: stream.storyboard_url,
      expiresAt: stream.expires_at,
    },
  });
  assert.equal(calls[0].url, `${BASE}/items/${ITEM}/authorization`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.body, undefined);
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer token");
  assert.equal(headers["Idempotency-Key"], undefined);
  assert.equal(calls[0].init.credentials, "omit");

  assert.deepEqual(decodeMaterial({ item_id: ITEM, kind: "video", source: "youtube", youtube_id: "aqz-KE-bpKQ", expires_at: stream.expires_at }, ITEM), {
    itemId: ITEM,
    kind: "video",
    source: "youtube",
    youtubeId: "aqz-KE-bpKQ",
    expiresAt: stream.expires_at,
  });
  const bunnyMaterial = decodeMaterial({ ...stream, storyboard_url: null }, ITEM);
  assert.equal(bunnyMaterial.kind === "video" && bunnyMaterial.source === "stream" ? bunnyMaterial.storyboardUrl : "unexpected", null);
  assert.equal(decodeMaterial({ item_id: ITEM, kind: "video", source: "placeholder", expires_at: stream.expires_at }, ITEM).kind, "video");
  assert.deepEqual(decodeMaterial({ item_id: ITEM, kind: "document", url: "https://storage.example/doc.pdf?sig=1", expires_at: stream.expires_at }, ITEM), {
    itemId: ITEM,
    kind: "document",
    url: "https://storage.example/doc.pdf?sig=1",
    expiresAt: stream.expires_at,
  });
});

test("material decoding is strict: another item, bad ids, insecure URLs and unknown sources are unreadable", () => {
  assert.throws(() => decodeMaterial({ ...stream, item_id: SESSION }, ITEM));
  assert.throws(() => decodeMaterial({ ...stream, stream_url: "http://stream.mux.com/abc.m3u8" }, ITEM));
  assert.throws(() => decodeMaterial({ ...stream, stream_url: "javascript:alert(1)" }, ITEM));
  assert.throws(() => decodeMaterial({ ...stream, source: "vimeo" }, ITEM));
  assert.throws(() => decodeMaterial({ ...stream, expires_at: "soon" }, ITEM));
  assert.throws(() => decodeMaterial({ item_id: ITEM, kind: "video", source: "youtube", youtube_id: "x\"><script>", expires_at: stream.expires_at }, ITEM));
  const { storyboard_url: _, ...missing } = stream;
  assert.throws(() => decodeMaterial(missing, ITEM));
});

test("an unreadable authorization is unavailable, never a guess", async () => {
  const { service } = setup(() => json(200, { ...stream, source: "unknown" }));
  assert.deepEqual(await service.authorize({ scope: new AccountScope("s"), academyId: ACADEMY, lessonId: LESSON }, ITEM), {
    ok: false,
    failure: { kind: "unavailable" },
  });
});

test("progress sessions open with the item id and decode tracked and untracked sessions", async () => {
  const { service, calls, lesson } = setup(() => json(201, { session_id: SESSION, item_id: ITEM, tracked: true, duration_seconds: 764, position_seconds: 258 }));
  assert.deepEqual(await service.openProgressSession(lesson, ITEM), {
    ok: true,
    value: { sessionId: SESSION, itemId: ITEM, tracked: true, durationSeconds: 764, positionSeconds: 258 },
  });
  assert.equal(calls[0].url, `${BASE}/progress-sessions`);
  assert.equal(calls[0].init.body, JSON.stringify({ item_id: ITEM }));
  assert.equal((calls[0].init.headers as Record<string, string>)["Idempotency-Key"], undefined);

  assert.equal(decodeProgressSession({ session_id: SESSION, item_id: ITEM, tracked: false, duration_seconds: null, position_seconds: 0 }, ITEM).tracked, false);
  assert.throws(() => decodeProgressSession({ session_id: SESSION, item_id: ITEM, tracked: true, duration_seconds: null, position_seconds: 0 }, ITEM));
  assert.throws(() => decodeProgressSession({ session_id: SESSION, item_id: ITEM, tracked: false, duration_seconds: 30, position_seconds: 0 }, ITEM));
  assert.throws(() => decodeProgressSession({ session_id: SESSION, item_id: ITEM, tracked: true, duration_seconds: 0, position_seconds: 0 }, ITEM));
  assert.throws(() => decodeProgressSession({ session_id: SESSION, item_id: ITEM, tracked: true, duration_seconds: 30, position_seconds: -1 }, ITEM));
});

test("checkpoints PUT the exact contract body and decode the receipt", async () => {
  const { service, calls, lesson } = setup(() => json(200, { position_seconds: 20, watched_seconds: 18.5, duration_seconds: 764, completed: false }));
  const result = await service.saveCheckpoint(lesson, SESSION, { sequence: 3, positionSeconds: 20, ranges: [[0, 10], [12, 20.5]] });
  assert.deepEqual(result, { ok: true, value: { positionSeconds: 20, watchedSeconds: 18.5, durationSeconds: 764, completed: false } });
  assert.equal(calls[0].url, `${BASE}/progress-sessions/${SESSION}`);
  assert.equal(calls[0].init.method, "PUT");
  assert.equal(calls[0].init.body, JSON.stringify({ sequence: 3, position_seconds: 20, ranges: [[0, 10], [12, 20.5]] }));
  assert.equal((calls[0].init.headers as Record<string, string>)["Idempotency-Key"], undefined);
});

test("invalid checkpoints and identifiers are refused locally without a request", async () => {
  const { service, calls, lesson } = setup(() => json(200, {}));
  assert.equal(validCheckpoint({ sequence: 0, positionSeconds: 0, ranges: [] }), false);
  assert.equal(validCheckpoint({ sequence: 1, positionSeconds: -1, ranges: [] }), false);
  assert.equal(validCheckpoint({ sequence: 1, positionSeconds: 1, ranges: [[5, 5]] }), false);
  assert.equal(validCheckpoint({ sequence: 1, positionSeconds: 1, ranges: Array.from({ length: 101 }, (_, i) => [i, i + 0.5] as const) }), false);
  assert.equal(validCheckpoint({ sequence: 1, positionSeconds: 1, ranges: [[0, 1]] }), true);
  assert.deepEqual(await service.saveCheckpoint(lesson, SESSION, { sequence: 1, positionSeconds: 1, ranges: [[3, 2]] }), { ok: false, failure: { kind: "invalid" } });
  assert.deepEqual(await service.saveCheckpoint(lesson, "../x", { sequence: 1, positionSeconds: 1, ranges: [] }), { ok: false, failure: { kind: "progress", reason: "session" } });
  assert.deepEqual(await service.authorize({ ...lesson, academyId: "../../admin" }, ITEM), { ok: false, failure: { kind: "not_found" } });
  assert.deepEqual(await service.openProgressSession(lesson, "not-a-uuid"), { ok: false, failure: { kind: "not_found" } });
  assert.equal(calls.length, 0);
});

test("failures map by status and stable code", async () => {
  const cases: [Response, unknown][] = [
    [failure(403, "LESSON_ACCESS_REQUIRED"), { kind: "access_required" }],
    [failure(403, "STUDENT_ACCOUNT_REQUIRED"), { kind: "student_required" }],
    [failure(403, "LEARNING_UNAVAILABLE", { reason: "suspended" }), { kind: "learning_unavailable", reason: "suspended" }],
    [failure(409, "LESSON_ORDER_REQUIRED"), { kind: "order_required" }],
    [failure(409, "MATERIAL_UNAVAILABLE"), { kind: "material_unavailable" }],
    [failure(409, "PROGRESS_UNAVAILABLE", { reason: "session" }), { kind: "progress", reason: "session" }],
    [failure(409, "PROGRESS_UNAVAILABLE", { reason: "content_changed" }), { kind: "progress", reason: "content_changed" }],
    [failure(409, "PROGRESS_UNAVAILABLE", { reason: "duration" }), { kind: "progress", reason: "duration" }],
    [failure(404, "NOT_FOUND"), { kind: "not_found" }],
    [failure(400, "INVALID_REQUEST"), { kind: "invalid" }],
    [failure(429, "THROTTLED", undefined, { "Retry-After": "600" }), { kind: "rate_limited", retryAfter: 600 }],
    [failure(503, "SERVICE_UNAVAILABLE", { reason: "provider" }), { kind: "provider" }],
    [failure(503, "SERVICE_UNAVAILABLE"), { kind: "unavailable" }],
    [failure(500, "INTERNAL"), { kind: "unavailable" }],
  ];
  for (const [response, expected] of cases) {
    const { service, lesson } = setup(() => response.clone());
    const result = await service.authorize(lesson, ITEM);
    assert.deepEqual(result, { ok: false, failure: expected }, JSON.stringify(expected));
  }
  assert.deepEqual(playbackFailureOf(new Error("boom")), { kind: "network" });
  assert.equal(isRefusal({ kind: "access_required" }), true);
  assert.equal(isRefusal({ kind: "learning_unavailable", reason: null }), true);
  assert.equal(isRefusal({ kind: "progress", reason: "session" }), false);
  assert.equal(isRefusal({ kind: "network" }), false);
});

test("a 401 refreshes once and retries the same checkpoint body", async () => {
  let attempts = 0;
  const tokens: string[] = [];
  const bodies: unknown[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async (force) => (force ? "fresh" : "stale") },
    fetch: async (_url, init) => {
      tokens.push((init.headers as Record<string, string>).Authorization);
      bodies.push(init.body);
      attempts += 1;
      return attempts === 1 ? failure(401, "UNAUTHENTICATED") : json(200, { position_seconds: 5, watched_seconds: 5, duration_seconds: 60, completed: false });
    },
    newId: () => "00000000-0000-4000-8000-000000000000",
  });
  const service = new ApiPlaybackService(api);
  const result = await service.saveCheckpoint({ scope: new AccountScope("s"), academyId: ACADEMY, lessonId: LESSON }, SESSION, { sequence: 1, positionSeconds: 5, ranges: [[0, 5]] });
  assert.equal(result.ok, true);
  assert.deepEqual(tokens, ["Bearer stale", "Bearer fresh"]);
  assert.equal(bodies[0], bodies[1]);
});

test("an ended account cancels and nothing commits", async () => {
  const { service, scope, lesson } = setup(() => new Promise<Response>(() => undefined));
  const pending = service.authorize(lesson, ITEM);
  scope.end();
  assert.deepEqual(await pending, { ok: false, failure: { kind: "cancelled" } });
});
