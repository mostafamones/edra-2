import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), staff: false as boolean, token: vi.fn(), video: vi.fn(), admin: vi.fn(), signed: vi.fn(), bucket: vi.fn(), update: vi.fn(),
}));
vi.mock("@/lib/supabase/authority", () => ({
  cookieAuthority: async () => { throw new Error("cookie authority must not be used by the bearer API"); },
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        if (name === "is_staff_account") return { data: mocks.staff, error: null };
        return mocks.rpc(name, args);
      },
    },
  } : null,
}));
vi.mock("@/lib/video/bunny", async (original) => ({ ...(await original<typeof import("@/lib/video/bunny")>()), playbackUrls: mocks.token, readVideo: mocks.video }));
const bunny = await vi.importActual<typeof import("@/lib/video/bunny")>("@/lib/video/bunny");
const VIDEO = "5d0b1c3e-8f2a-4b6c-9d7e-1a2b3c4d5e6f";
vi.mock("@/modules/content/media", () => ({ mediaAdmin: mocks.admin }));

const playback = await import("./playback");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ACADEMY = id(1), PAUSED = id(2), WAITING = id(3), LESSON = id(10), ITEM = id(20), SESSION = id(40), KEY = id(50), ASSET = id(60);
const NOW = 1_800_000_000_000;
const academies = [
  { id: ACADEMY, name: "Newton", slug: "newton", icon: "atom", access: "active", participationType: "online_only" },
  { id: PAUSED, name: "Atlas", slug: "atlas", icon: "atom", access: "suspended", participationType: "in_person" },
  { id: WAITING, name: "Orbit", slug: "orbit", icon: "atom", access: "not_started", participationType: "in_person" },
];
const receipt = { grantId: KEY, issuedAt: "2026-12-15T10:00:00Z", expiresAt: "2026-12-17T10:00:00Z", previousExpiry: "2026-12-10T10:00:00Z" };

type Answer = { data?: unknown; error?: { message: string; code?: string } | null };
function database(answers: Record<string, Answer | ((args: Record<string, unknown>) => Answer)>) {
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    const answer = name === "list_my_student_academies" ? answers[name] ?? { data: academies } : answers[name];
    if (!answer) throw new Error(`unexpected rpc ${name}`);
    const value = typeof answer === "function" ? answer(args) : answer;
    return { data: value.data ?? null, error: value.error ?? null };
  });
}
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const base = (academy = ACADEMY) => `http://edra.localhost:3000/api/v1/student/academies/${academy}/lessons/${LESSON}`;
const send = (url: string, method: string, json?: unknown, headers: Record<string, string> = auth) => new Request(url, {
  method, headers: { ...headers, ...(json === undefined ? {} : { "content-type": "application/json" }) }, ...(json === undefined ? {} : { body: JSON.stringify(json) }),
});
const body = async (response: Response) => ({ status: response.status, json: await response.json() });
const calls = (name: string) => mocks.rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
const params = (academyId = ACADEMY) => ({ academyId, lessonId: LESSON });
const authorize = (headers?: Record<string, string>, academyId = ACADEMY, itemId = ITEM) =>
  playback.authorization.POST(send(`${base(academyId)}/items/${itemId}/authorization`, "POST", undefined, headers), { ...params(academyId), itemId });
const material = (data: Record<string, unknown>) => ({ authorize_content_material: { data: { playbackId: null, storagePath: null, youtubeId: null, ...data } } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  mocks.staff = false;
  vi.stubEnv("BUNNY_STREAM_CDN_HOSTNAME", "vz-test.b-cdn.net"); vi.stubEnv("BUNNY_STREAM_TOKEN_KEY", "test-token-key");
  mocks.token.mockImplementation(bunny.playbackUrls);
  mocks.video.mockReset();
  mocks.admin.mockReturnValue({ storage: { from: mocks.bucket }, from: () => ({ update: mocks.update }) });
  mocks.bucket.mockReturnValue({ createSignedUrl: mocks.signed });
  mocks.signed.mockResolvedValue({ data: { signedUrl: "https://storage.invalid/signed?token=short" }, error: null });
});

afterEach(() => { vi.unstubAllEnvs(); });

describe("POST …/items/{itemId}/authorization", () => {
  it("issues signed stream URLs capped at the access expiry, without provider ids or storage paths", async () => {
    const expiresAt = new Date(NOW + 300_000).toISOString();
    database(material({ kind: "video", playbackId: VIDEO, expiresAt }));
    const { status, json } = await body(await authorize());
    expect(status).toBe(200);
    const signed = `https://vz-test.b-cdn.net/${VIDEO}`;
    expect(json).toEqual({
      item_id: ITEM, kind: "video", source: "stream", expires_at: expiresAt,
      stream_url: expect.stringMatching(new RegExp(`^${signed}/playlist\\.m3u8\\?token=HS256-[A-Za-z0-9_-]{43}&token_path=%2F${VIDEO}%2F&expires=${NOW / 1000 + 300}$`)),
      thumbnail_url: expect.stringMatching(new RegExp(`^${signed}/thumbnail\\.jpg\\?token=HS256-[A-Za-z0-9_-]{43}&token_path=%2F${VIDEO}%2F&expires=${NOW / 1000 + 300}$`)),
      storyboard_url: null,
    });
    expect(mocks.token.mock.calls).toEqual([[VIDEO, NOW / 1000 + 300]]);
    expect(calls("authorize_content_material")).toEqual([{ p_academy_id: ACADEMY, p_lesson_id: LESSON, p_item_id: ITEM }]);
    expect(JSON.stringify(json)).not.toMatch(/playback_id|asset|storage_path|signing|test-token-key/);
    expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("returns YouTube and placeholder videos without signing anything", async () => {
    const expiresAt = new Date(NOW + 60_000).toISOString();
    database(material({ kind: "video", youtubeId: "4BUq8tldjyo", expiresAt }));
    expect((await body(await authorize())).json).toEqual({ item_id: ITEM, kind: "video", source: "youtube", youtube_id: "4BUq8tldjyo", expires_at: expiresAt });
    database(material({ kind: "video", expiresAt }));
    expect((await body(await authorize())).json).toEqual({ item_id: ITEM, kind: "video", source: "placeholder", expires_at: expiresAt });
    expect(mocks.token).not.toHaveBeenCalled();
  });

  it.each([[30, 30], [3600, 120]])("signs a private document link for at most two minutes and the remaining access (%s s left)", async (left, ttl) => {
    database(material({ kind: "document", storagePath: "academy/private.pdf", expiresAt: new Date(NOW + left * 1000).toISOString() }));
    const { status, json } = await body(await authorize());
    expect(status).toBe(200);
    expect(json).toEqual({ item_id: ITEM, kind: "document", url: "https://storage.invalid/signed?token=short", expires_at: new Date(NOW + ttl * 1000).toISOString() });
    expect(mocks.bucket).toHaveBeenCalledWith("content-documents");
    expect(mocks.signed).toHaveBeenCalledWith("academy/private.pdf", ttl);
  });

  it.each([
    ["access_required", 403, "LESSON_ACCESS_REQUIRED", undefined],
    ["lesson_order_required", 409, "LESSON_ORDER_REQUIRED", undefined],
    ["material_unavailable", 409, "MATERIAL_UNAVAILABLE", undefined],
    ["student_unavailable", 403, "LEARNING_UNAVAILABLE", { reason: "unavailable" }],
    ["content_unavailable", 404, "NOT_FOUND", undefined],
  ])("maps a database refusal %s and signs nothing", async (message, status, code, details) => {
    database({ authorize_content_material: { error: { message } } });
    const result = await body(await authorize());
    expect(result.status).toBe(status);
    expect(result.json.error).toMatchObject({ code, ...(details ? { details } : {}) });
    expect(mocks.token).not.toHaveBeenCalled(); expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("refuses an authorization that has already expired", async () => {
    database(material({ kind: "video", playbackId: VIDEO, expiresAt: new Date(NOW - 1000).toISOString() }));
    const { status, json } = await body(await authorize());
    expect(status).toBe(403);
    expect(json.error.code).toBe("LESSON_ACCESS_REQUIRED");
    expect(mocks.token).not.toHaveBeenCalled();
  });

  it("reports access expiry if the deadline passes during token signing", async () => {
    database(material({ kind: "video", playbackId: VIDEO, expiresAt: new Date(NOW + 1000).toISOString() }));
    mocks.token.mockImplementationOnce(() => {
      vi.mocked(Date.now).mockReturnValue(NOW + 1000);
      throw new Error("Playback access has expired.");
    });
    expect(await body(await authorize())).toMatchObject({ status: 403, json: { error: { code: "LESSON_ACCESS_REQUIRED" } } });
  });

  it("never advertises document access beyond its original deadline", async () => {
    const expiresAt = new Date(NOW + 4000).toISOString();
    database(material({ kind: "document", storagePath: "academy/private.pdf", expiresAt }));
    mocks.signed.mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(NOW + 2000);
      return { data: { signedUrl: "https://storage.invalid/signed" }, error: null };
    });
    expect(await body(await authorize())).toMatchObject({ status: 200, json: { expires_at: expiresAt } });
  });

  it("answers provider and configuration failures as a retryable 503 without their messages", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const expiresAt = new Date(NOW + 60_000).toISOString();
    database(material({ kind: "video", playbackId: VIDEO, expiresAt }));
    vi.stubEnv("BUNNY_STREAM_TOKEN_KEY", "");
    let result = await body(await authorize());
    expect(result).toMatchObject({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE", details: { reason: "provider" } } } });
    expect(JSON.stringify(result.json)).not.toMatch(/BUNNY|configured/);
    database(material({ kind: "document", storagePath: "academy/private.pdf", expiresAt }));
    mocks.signed.mockResolvedValue({ data: null, error: { message: "bucket secret detail" } });
    result = await body(await authorize());
    expect(result).toMatchObject({ status: 503, json: { error: { details: { reason: "provider" } } } });
    expect(JSON.stringify(result.json)).not.toMatch(/bucket|private\.pdf/);
    mocks.admin.mockImplementation(() => { throw new Error("SUPABASE_SERVICE_ROLE_KEY missing"); });
    result = await body(await authorize());
    expect(result).toMatchObject({ status: 503, json: { error: { details: { reason: "provider" } } } });
    expect(JSON.stringify(result.json)).not.toMatch(/SERVICE_ROLE/);
    database({ authorize_content_material: { error: { message: "unexpected internal failure" } } });
    result = await body(await authorize());
    expect(result).toMatchObject({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE" } } });
    expect(result.json.error.details).toBeUndefined();
    error.mockRestore();
  });

  it("treats a malformed database answer as a server fault, not a client error", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    database({ authorize_content_material: { data: { kind: "spreadsheet" } } });
    expect((await body(await authorize())).json.error.code).toBe("SERVICE_UNAVAILABLE");
    database({ redeem_content_coupon: { data: { unexpected: true } } });
    const redeemed = await playback.couponRedemptions.POST(send(`${base()}/coupon-redemptions`, "POST", { code: "AB7K9M3R" }, { ...auth, "idempotency-key": KEY }), params());
    expect((await body(redeemed)).json.error.code).toBe("SERVICE_UNAVAILABLE");
    error.mockRestore();
  });

  it("refuses suspended, not-started and unconnected academies before any learning read", async () => {
    database({});
    expect((await body(await authorize(auth, PAUSED))).json.error).toMatchObject({ code: "LEARNING_UNAVAILABLE", details: { reason: "suspended" } });
    expect((await body(await authorize(auth, WAITING))).json.error).toMatchObject({ code: "LEARNING_UNAVAILABLE", details: { reason: "not_started" } });
    expect((await authorize(auth, id(99))).status).toBe(404);
    expect((await authorize(auth, ACADEMY, "not-a-uuid")).status).toBe(404);
    expect(calls("authorize_content_material")).toEqual([]);
  });

  it("requires a student bearer token and rejects mixed credentials", async () => {
    database({});
    expect((await authorize({})).status).toBe(401);
    expect((await authorize({ authorization: "Bearer bad.bad.bad" })).status).toBe(401);
    expect((await body(await authorize({ ...auth, cookie: "edra-auth-v1=x" }))).json.error.code).toBe("AMBIGUOUS_AUTHENTICATION");
    mocks.staff = true;
    expect((await body(await authorize())).json.error.code).toBe("STUDENT_ACCOUNT_REQUIRED");
    expect(calls("authorize_content_material")).toEqual([]);
  });
});

describe("progress sessions", () => {
  const start = (json: unknown, academyId = ACADEMY) => playback.progressSessions.POST(send(`${base(academyId)}/progress-sessions`, "POST", json), params(academyId));
  const save = (json: unknown, sessionId = SESSION) =>
    playback.progressSession.PUT(send(`${base()}/progress-sessions/${sessionId}`, "PUT", json), { ...params(), sessionId });
  const checkpoint = { sequence: 3, position_seconds: 42.5, ranges: [[10, 20], [30, 42.5]] };

  it("opens a tracked session from the trusted duration without provider identifiers", async () => {
    database({ start_my_content_progress: { data: { sessionId: SESSION, assetId: ASSET, providerAssetId: VIDEO, durationSeconds: 600, positionSeconds: 120 } } });
    const { status, json } = await body(await start({ item_id: ITEM }));
    expect(status).toBe(201);
    expect(json).toEqual({ session_id: SESSION, item_id: ITEM, tracked: true, duration_seconds: 600, position_seconds: 120 });
    expect(calls("start_my_content_progress")).toEqual([{ p_academy_id: ACADEMY, p_lesson_id: LESSON, p_item_id: ITEM }]);
    expect(mocks.video).not.toHaveBeenCalled();
  });

  it("reports an open-only YouTube session as untracked", async () => {
    database({ start_my_content_progress: { data: { sessionId: SESSION, assetId: ASSET, providerAssetId: null, youtubeId: "4BUq8tldjyo", durationSeconds: null, positionSeconds: 0 } } });
    expect((await body(await start({ item_id: ITEM }))).json).toMatchObject({ tracked: false, duration_seconds: null });
    expect(mocks.video).not.toHaveBeenCalled();
  });

  it("backfills an authorized older video's duration and answers provider failure as 503", async () => {
    database({ start_my_content_progress: { data: { sessionId: SESSION, assetId: ASSET, providerAssetId: VIDEO, durationSeconds: null, positionSeconds: 0 } } });
    mocks.video.mockResolvedValue({ guid: VIDEO, status: 4, length: 125 });
    mocks.update.mockReturnValue({ eq: () => ({ eq: () => ({ is: async () => ({ error: null }) }) }) });
    expect((await body(await start({ item_id: ITEM }))).json).toMatchObject({ tracked: true, duration_seconds: 125 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.video.mockRejectedValue(new Error("Bunny 500: AccessKey abc"));
    const failed = await body(await start({ item_id: ITEM }));
    expect(failed).toMatchObject({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE", details: { reason: "provider" } } } });
    expect(JSON.stringify(failed.json)).not.toMatch(/Bunny|abc/);
    error.mockRestore();
  });

  it("maps access, order and missing-duration refusals", async () => {
    database({ start_my_content_progress: { error: { message: "lesson_order_required" } } });
    expect((await body(await start({ item_id: ITEM }))).json.error.code).toBe("LESSON_ORDER_REQUIRED");
    database({ start_my_content_progress: { error: { message: "access_required" } } });
    expect((await start({ item_id: ITEM })).status).toBe(403);
    database({ start_my_content_progress: { data: { sessionId: SESSION, assetId: ASSET, providerAssetId: null, durationSeconds: null, positionSeconds: 0 } } });
    expect((await body(await start({ item_id: ITEM }))).json.error).toMatchObject({ code: "PROGRESS_UNAVAILABLE", details: { reason: "duration" } });
  });

  it("validates the start body before the database", async () => {
    database({});
    for (const json of [undefined, {}, { item_id: "x" }, { item_id: ITEM, position: 3 }]) expect((await start(json)).status).toBe(400);
    expect((await body(await start({ item_id: ITEM }, PAUSED))).json.error.code).toBe("LEARNING_UNAVAILABLE");
    expect(calls("start_my_content_progress")).toEqual([]);
  });

  it("saves a checkpoint and answers the same totals when it is retried with the same sequence", async () => {
    const totals = { positionSeconds: 42.5, watchedSeconds: 300, durationSeconds: 600, completed: false };
    database({ save_my_content_progress: { data: totals } });
    const first = await body(await save(checkpoint));
    const retried = await body(await save(checkpoint));
    expect(first).toEqual({ status: 200, json: { position_seconds: 42.5, watched_seconds: 300, duration_seconds: 600, completed: false } });
    expect(retried).toEqual(first);
    const sent = { p_academy_id: ACADEMY, p_lesson_id: LESSON, p_session_id: SESSION, p_sequence: 3, p_position: 42.5, p_ranges: [[10, 20], [30, 42.5]] };
    expect(calls("save_my_content_progress")).toEqual([sent, sent]);
  });

  it.each([
    ["material_unavailable", "PROGRESS_UNAVAILABLE", { reason: "session" }],
    ["content_conflict", "PROGRESS_UNAVAILABLE", { reason: "content_changed" }],
    ["progress_unavailable", "PROGRESS_UNAVAILABLE", { reason: "duration" }],
    ["access_required", "LESSON_ACCESS_REQUIRED", undefined],
    ["validation", "INVALID_REQUEST", undefined],
  ])("maps a refused checkpoint %s", async (message, code, details) => {
    database({ save_my_content_progress: { error: { message } } });
    const { json } = await body(await save(checkpoint));
    expect(json.error.code).toBe(code);
    if (details) expect(json.error.details).toEqual(details);
  });

  it("rejects forged or oversized checkpoints before the database", async () => {
    database({});
    const ranges = Array.from({ length: 101 }, (_, n) => [n, n + 0.5]);
    for (const json of [{ ...checkpoint, sequence: 0 }, { ...checkpoint, position_seconds: -1 }, { ...checkpoint, position_seconds: 50000 },
      { ...checkpoint, ranges }, { ...checkpoint, ranges: [[1]] }, { ...checkpoint, extra: true }, { sequence: 1 }]) {
      expect((await save(json)).status).toBe(400);
    }
    expect((await save(checkpoint, "nope")).status).toBe(404);
    expect(calls("save_my_content_progress")).toEqual([]);
  });
});

describe("coupon redemption and annual extension", () => {
  const redeem = (json: unknown, key: string | null = KEY, academyId = ACADEMY) => playback.couponRedemptions.POST(
    send(`${base(academyId)}/coupon-redemptions`, "POST", json, key ? { ...auth, "idempotency-key": key } : auth), params(academyId));
  const extend = (key: string | null = KEY, academyId = ACADEMY) => playback.extension.POST(
    send(`${base(academyId)}/extension`, "POST", undefined, key ? { ...auth, "idempotency-key": key } : auth), params(academyId));

  it("requires an Idempotency-Key and uses it as the request id, normalizing the code", async () => {
    database({ redeem_content_coupon: { data: receipt } });
    expect((await body(await redeem({ code: "reg-ab7k 9m3r" }, null))).json.error).toMatchObject({ code: "INVALID_REQUEST", message: expect.stringContaining("Idempotency-Key") });
    expect((await redeem({ code: "reg-ab7k 9m3r" }, "not-a-uuid")).status).toBe(400);
    expect(calls("redeem_content_coupon")).toEqual([]);
    const first = await body(await redeem({ code: "reg-ab7k 9m3r" }));
    expect(first).toEqual({ status: 200, json: { grant: { id: KEY, issued_at: receipt.issuedAt, expires_at: receipt.expiresAt, previous_expiry: receipt.previousExpiry } } });
    // A lost response is retried with the same key and code; the database returns the stored receipt.
    expect(await body(await redeem({ code: "REGAB7K9M3R" }))).toEqual(first);
    expect(calls("redeem_content_coupon")).toEqual([
      { p_academy_id: ACADEMY, p_lesson_id: LESSON, p_code: "REGAB7K9M3R", p_request_id: KEY },
      { p_academy_id: ACADEMY, p_lesson_id: LESSON, p_code: "REGAB7K9M3R", p_request_id: KEY },
    ]);
  });

  it.each([
    ["code_unavailable", 422, "COUPON_UNAVAILABLE"],
    ["unavailable", 422, "COUPON_UNAVAILABLE"],
    ["code_used", 409, "COUPON_USED"],
    ["coupon_type_mismatch", 422, "COUPON_TYPE_MISMATCH"],
    ["prerequisites_required", 409, "PREREQUISITES_REQUIRED"],
    ["request_conflict", 409, "IDEMPOTENCY_CONFLICT"],
  ])("maps a returned coupon denial %s", async (denial, status, code) => {
    database({ redeem_content_coupon: { data: { error: denial } } });
    const result = await body(await redeem({ code: "AB7K9M3R" }));
    expect(result.status).toBe(status);
    expect(result.json.error.code).toBe(code);
  });

  it("passes the database attempt throttle through with its ten-minute retry", async () => {
    database({ redeem_content_coupon: { data: { error: "coupon_rate_limited" } } });
    const response = await redeem({ code: "AB7K9M3R" });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("600");
  });

  it("rejects malformed codes and restricted academies without a redemption attempt", async () => {
    database({});
    expect((await body(await redeem({ code: "!!" }))).json.error).toMatchObject({ code: "COUPON_UNAVAILABLE", details: { reason: "format" } });
    expect((await redeem({})).status).toBe(400);
    expect((await body(await redeem({ code: "AB7K9M3R" }, KEY, PAUSED))).json.error.details).toEqual({ reason: "suspended" });
    expect((await body(await redeem({ code: "AB7K9M3R" }, KEY, WAITING))).json.error.details).toEqual({ reason: "not_started" });
    expect(calls("redeem_content_coupon")).toEqual([]);
  });

  it("activates the annual extension once per key and replays the first receipt", async () => {
    database({ extend_my_content_access: { data: receipt } });
    expect((await extend(null)).status).toBe(400);
    const first = await body(await extend());
    expect(first.status).toBe(200);
    expect(first.json.grant).toEqual({ id: KEY, issued_at: receipt.issuedAt, expires_at: receipt.expiresAt, previous_expiry: receipt.previousExpiry });
    expect(await body(await extend())).toEqual(first);
    expect(calls("extend_my_content_access")).toEqual([{ p_academy_id: ACADEMY, p_lesson_id: LESSON, p_request_id: KEY }, { p_academy_id: ACADEMY, p_lesson_id: LESSON, p_request_id: KEY }]);
  });

  it.each([
    ["extension_used", "EXTENSION_USED", undefined],
    ["access_not_expired", "EXTENSION_NOT_ELIGIBLE", { reason: "active" }],
    ["previous_access_required", "EXTENSION_NOT_ELIGIBLE", { reason: "never_granted" }],
    ["access_revoked", "EXTENSION_NOT_ELIGIBLE", { reason: "revoked" }],
    ["prerequisites_required", "PREREQUISITES_REQUIRED", undefined],
    ["request_conflict", "IDEMPOTENCY_CONFLICT", undefined],
    ["student_unavailable", "LEARNING_UNAVAILABLE", { reason: "unavailable" }],
  ])("maps a refused extension %s", async (message, code, details) => {
    database({ extend_my_content_access: { error: { message } } });
    const { status, json } = await body(await extend());
    expect(json.error.code).toBe(code);
    expect(status).toBeGreaterThanOrEqual(400);
    if (details) expect(json.error.details).toEqual(details);
  });

  it("never extends in a suspended academy or for a staff account", async () => {
    database({});
    expect((await body(await extend(KEY, PAUSED))).json.error.details).toEqual({ reason: "suspended" });
    mocks.staff = true;
    expect((await body(await extend())).json.error.code).toBe("STUDENT_ACCOUNT_REQUIRED");
    expect(calls("extend_my_content_access")).toEqual([]);
  });
});
