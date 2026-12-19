import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
  vi.stubEnv("EDRA_APP_ORIGIN", "https://app.example.test");
});

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const LESSON = "77777777-7777-4777-8777-777777777777";
const YEAR = "22222222-2222-4222-8222-222222222222";
const ASSET = "33333333-3333-4333-8333-333333333333";
const ITEM = "55555555-5555-4555-8555-555555555555";
const VIDEO = "66666666-6666-4666-8666-666666666666";

type Call = [string, ...unknown[]];
const state = vi.hoisted(() => ({
  role: "instructor" as string | null,
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  lesson: null as Record<string, unknown> | null,
  asset: null as Record<string, unknown> | null,
  calls: [] as Call[],
  workspace: null as unknown,
  types: [] as unknown[],
  videoError: null as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/video/bunny", async (original) => ({
  ...(await original<typeof import("@/lib/video/bunny")>()),
  createVideo: async (assetId: string) => { if (state.videoError) throw new Error(state.videoError); state.calls.push(["video.create", assetId]); return VIDEO; },
  readVideo: async () => ({ guid: VIDEO, status: 0 }),
  deleteVideo: async () => undefined,
  uploadTicket: (guid: string) => ({ endpoint: "https://video.bunnycdn.com/tusupload", headers: { AuthorizationSignature: "sig", AuthorizationExpire: "1800003600", VideoId: guid, LibraryId: "42" }, expiresAt: 1800003600 }),
}));
vi.mock("@/modules/content/media", () => ({
  mediaAdmin: () => {
    const chain: Record<string, unknown> = {};
    for (const name of ["update", "eq", "neq", "is"]) chain[name] = () => chain;
    chain.select = async () => ({ data: [{ id: ASSET }], error: null });
    return { from: () => chain };
  },
  synchronizeVideo: async () => "processing",
}));
vi.mock("@/modules/content/data", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readContentLesson: async () => ({
    lesson: state.lesson, program: { id: "p" }, userId: "user-1", manager: false, assets: [], feedback: [], revisions: [], labelIds: [],
    inheritedArtwork: { artwork: "physics/prism", color: "#124abc", from: "Optics" },
  }),
  readContentWorkspace: async (_academy: string, _authority: unknown, scope?: unknown) => { state.calls.push(["workspace", scope]); return state.workspace; },
}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token !== "aaa.bbb.ccc" ? null : {
    userId: "user-1",
    db: {
      rpc: async (name: string, args: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push(["rpc", name, args]);
        return state.rpc[name] ?? { data: null, error: null };
      },
      storage: { from: (bucket: string) => ({ createSignedUploadUrl: async (path: string) => { state.calls.push(["sign", bucket, path]); return { data: { signedUrl: "https://project.supabase.co/upload/sign" }, error: null }; } }) },
      from: (table: string) => {
        const chain: Record<string, unknown> = {};
        for (const name of ["select", "eq", "is", "or", "order"]) chain[name] = () => chain;
        const row = () => (table === "academy_memberships" ? (state.role ? { role: state.role } : null)
          : table === "content_lessons" ? state.lesson : table === "content_assets" ? state.asset : null);
        if (table === "content_types") chain.then = (resolve: (value: unknown) => void) => resolve({ data: state.types, error: null });
        chain.maybeSingle = async () => ({ data: row(), error: null });
        chain.single = async () => ({ data: row(), error: row() ? null : { message: "not_found" } });
        return chain;
      },
    },
  },
  cookieAuthority: async () => null,
}));

import * as lessons from "@/lib/api/adapters/v1/academies/[academyId]/lessons/handler.server";
import * as assets from "@/lib/api/adapters/v1/academies/[academyId]/assets/handler.server";

const auth = { authorization: "Bearer aaa.bbb.ccc" };
const base = `http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}/lessons`;
const p = { academyId: ACADEMY, lessonId: LESSON };
const send = (method: string, path: string, body: unknown) =>
  new Request(`${base}${path}`, { method, headers: { ...auth, "content-type": "application/json", "idempotency-key": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }, body: JSON.stringify(body) });
const rpcArgs = (name: string) => state.calls.find((c) => c[0] === "rpc" && c[1] === name)?.[2] as Record<string, unknown> | undefined;
const fail = (message: string) => ({ data: null, error: { message } });
const document = { title: "Linear equations", description: "", access_days: 7, items: [{ id: ITEM, kind: "explanation", title: "Intro", asset_id: ASSET }] };

beforeEach(() => {
  state.role = "instructor";
  state.rpc = {};
  state.calls = [];
  state.lesson = { id: LESSON, state: "draft", version: 3, published_version: 0, published_revision: 0, review_requested_at: null, created_by: "user-1", program_id: "p", draft: {} };
  state.asset = { id: ASSET, academy_id: ACADEMY, kind: "video", name: "intro.mp4", lesson_id: LESSON, status: "uploading", provider_upload_id: null, deletion_token: null, storage_path: "a/b.pdf" };
  state.workspace = null;
  state.types = [];
  state.videoError = null;
});

describe("staff lessons", () => {
  it("denies non-members and unauthenticated callers before any command", async () => {
    state.role = null;
    expect((await lessons.actions.POST(send("POST", `/${LESSON}/actions`, { action: "publish", version: 3 }), p)).status).toBe(403);
    expect((await lessons.lesson.GET(new Request(`${base}/${LESSON}`), p)).status).toBe(401);
    expect(state.calls.some((c) => c[1] === "change_content_lesson")).toBe(false);
  });

  it.each([
    [null, "physics/prism", "#124abc"],
    ["retired/art", "physics/prism", "#124abc"],
    ["physics/atom", "physics/atom", "#227766"],
  ])("resolves lesson detail artwork for %s", async (artwork, expected, color) => {
    state.lesson = { ...state.lesson, artwork, artwork_color: "#227766", draft: { items: [] } };
    const response = await lessons.lesson.GET(new Request(`${base}/${LESSON}`, { headers: auth }), p);
    expect(await response.json()).toMatchObject({ artwork: expected, artwork_color: color });
  });

  it("creates a lesson with the client's id and answers a replay of the same creation", async () => {
    state.lesson = null;
    const body = { lesson_id: LESSON, year_id: YEAR, level_id: "g10", track_id: null, title: "Linear equations" };
    const created = await lessons.lessons.POST(send("POST", "", body), { academyId: ACADEMY });
    expect(created.status).toBe(201);
    expect(rpcArgs("create_content_lesson")).toEqual({ p_academy_id: ACADEMY, p_year_id: YEAR, p_level_id: "g10", p_track_id: null, p_lesson_id: LESSON, p_title: "Linear equations" });
    state.rpc.create_content_lesson = fail("validation");
    state.lesson = { id: LESSON, version: 1, created_by: "user-1" };
    const replay = await lessons.lessons.POST(send("POST", "", body), { academyId: ACADEMY });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ id: LESSON, version: 1 });
    state.lesson = { id: LESSON, version: 1, created_by: "someone-else" };
    expect((await lessons.lessons.POST(send("POST", "", body), { academyId: ACADEMY })).status).toBe(400);
  });

  it("saves the working draft from snake_case with its version and reconciles a replayed save", async () => {
    state.lesson = { ...state.lesson!, version: 4 };
    const saved = await lessons.lesson.PATCH(send("PATCH", `/${LESSON}`, { version: 3, document }), p);
    expect(saved.status).toBe(200);
    expect(rpcArgs("save_content_lesson")).toMatchObject({ p_version: 3, p_document: { title: "Linear equations", accessDays: 7, items: [{ id: ITEM, kind: "explanation", assetId: ASSET }] } });
    state.rpc.save_content_lesson = fail("content_conflict");
    state.lesson = { ...state.lesson!, version: 4, draft: { title: "Linear equations", description: "", accessDays: 7, items: [{ id: ITEM, kind: "explanation", title: "Intro", assetId: ASSET }] } };
    const replay = await lessons.lesson.PATCH(send("PATCH", `/${LESSON}`, { version: 3, document }), p);
    expect(await replay.json()).toMatchObject({ version: 4, replayed: true });
    state.lesson = { ...state.lesson!, version: 6 };
    const stale = await lessons.lesson.PATCH(send("PATCH", `/${LESSON}`, { version: 3, document }), p);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "CONTENT_CONFLICT", details: { version: 6 } } });
    expect((await lessons.lesson.PATCH(send("PATCH", `/${LESSON}`, { version: 3, document: { title: "" } }), p)).status).toBe(400);
  });

  it("reads lesson settings choices: coupon types, prerequisite candidates and lesson types (retired kept)", async () => {
    const OTHER = "88888888-8888-4888-8888-888888888888";
    const EXAM = "99999999-9999-4999-8999-999999999999";
    state.rpc.get_content_requirement_options = { data: {
      types: [{ id: YEAR, name: "Regular" }],
      lessons: [{ id: OTHER, title: "Fractions", assessments: [{ id: EXAM, kind: "exam", title: "Fractions check" }] }, { id: ITEM, title: "Intro", assessments: null }],
    }, error: null };
    state.types = [{ id: ASSET, name: "Revision", retired_at: null }, { id: ITEM, name: "Bootcamp", retired_at: "2026-10-01T00:00:00Z" }];
    const response = await lessons.requirementOptions.GET(new Request(`${base}/${LESSON}/requirement-options`, { headers: auth }), p);
    expect(response.status).toBe(200);
    expect(rpcArgs("get_content_requirement_options")).toEqual({ p_academy_id: ACADEMY, p_lesson_id: LESSON });
    expect(await response.json()).toEqual({
      coupon_types: [{ id: YEAR, name: "Regular" }],
      lesson_types: [{ id: ITEM, name: "Bootcamp", retired: true }, { id: ASSET, name: "Revision", retired: false }],
      lessons: [{ id: OTHER, title: "Fractions", assessments: [{ id: EXAM, kind: "exam", title: "Fractions check" }] }, { id: ITEM, title: "Intro", assessments: null }],
    });
  });

  it("refuses lesson settings choices to non-members, for other academies' lessons and when the database denies them", async () => {
    const url = new Request(`${base}/${LESSON}/requirement-options`, { headers: auth });
    state.role = null;
    expect((await lessons.requirementOptions.GET(url, p)).status).toBe(403);
    state.role = "instructor";
    state.lesson = null;
    expect((await lessons.requirementOptions.GET(url, p)).status).toBe(404);
    expect(state.calls.some((c) => c[1] === "get_content_requirement_options")).toBe(false);
    state.lesson = { id: LESSON, state: "draft", version: 3, created_by: "user-1" };
    state.rpc.get_content_requirement_options = fail("forbidden");
    expect((await lessons.requirementOptions.GET(url, p)).status).toBe(403);
    state.rpc.get_content_requirement_options = { data: { types: "nope" }, error: null };
    expect((await lessons.requirementOptions.GET(url, p)).status).toBe(500);
    expect((await lessons.requirementOptions.GET(new Request(`${base}/not-a-guid/requirement-options`, { headers: auth }), { ...p, lessonId: "not-a-guid" })).status).toBe(404);
  });

  it("runs lifecycle actions through the web command and maps refusals to codes with the web message", async () => {
    const ok = await lessons.actions.POST(send("POST", `/${LESSON}/actions`, { action: "submit", version: 3 }), p);
    expect(ok.status).toBe(200);
    expect(rpcArgs("change_content_lesson")).toEqual({ p_academy_id: ACADEMY, p_lesson_id: LESSON, p_version: 3, p_action: "submit", p_feedback: "" });
    state.rpc.change_content_lesson = fail("explanation_required");
    const refused = await lessons.actions.POST(send("POST", `/${LESSON}/actions`, { action: "publish", version: 3 }), p);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: { code: "CONTENT_REJECTED", message: "Add at least one ready explanation video before publishing." } });
    state.rpc.change_content_lesson = fail("forbidden");
    expect((await lessons.actions.POST(send("POST", `/${LESSON}/actions`, { action: "archive", version: 3 }), p)).status).toBe(403);
    state.rpc.change_content_lesson = fail("content_conflict");
    const stale = await lessons.actions.POST(send("POST", `/${LESSON}/actions`, { action: "publish", version: 2 }), p);
    expect(await stale.json()).toMatchObject({ error: { code: "CONTENT_CONFLICT", details: { version: 3, state: "draft" } } });
    expect((await lessons.actions.POST(send("POST", `/${LESSON}/actions`, { action: "delete", version: 3 }), p)).status).toBe(400);
  });

  it("schedules publication at an academy-local time and keeps the schedule read for managers", async () => {
    state.rpc.schedule_content_publication = { data: { state: "pending", generation: 2, scheduledFor: "2026-12-20T08:00:00Z" }, error: null };
    const scheduled = await lessons.publication.POST(send("POST", `/${LESSON}/publication`, { action: "schedule", date: "2026-12-20", time: "10:00", generation: 1 }), p);
    expect(await scheduled.json()).toEqual({ state: "pending", generation: 2, scheduled_for: "2026-12-20T08:00:00Z" });
    expect(rpcArgs("schedule_content_publication")).toMatchObject({ p_at: "2026-12-20T08:00:00.000Z", p_generation: 1 });
    expect((await lessons.publication.POST(send("POST", `/${LESSON}/publication`, { action: "schedule", date: "2026-02-30", time: "10:00", generation: 1 }), p)).status).toBe(400);
    expect((await lessons.publication.GET(new Request(`${base}/${LESSON}/publication`, { headers: auth }), p)).status).toBe(403);
  });

  it("starts uploads without exposing anything but the upload target, and completes documents", async () => {
    const video = await lessons.uploads.POST(send("POST", `/${LESSON}/uploads`, { asset_id: ASSET, kind: "video", name: "intro.mp4", mime: "video/mp4", size: 1000 }), p);
    expect(await video.json()).toEqual({ asset_id: ASSET, kind: "video", upload: {
      method: "TUS", url: "https://video.bunnycdn.com/tusupload", expires_at: new Date(1800003600 * 1000).toISOString(),
      headers: { AuthorizationSignature: "sig", AuthorizationExpire: "1800003600", VideoId: VIDEO, LibraryId: "42" },
    } });
    expect(state.calls).toContainEqual(["video.create", ASSET]);
    state.asset = { ...state.asset!, kind: "document" };
    const doc = await lessons.uploads.POST(send("POST", `/${LESSON}/uploads`, { asset_id: ASSET, kind: "document", name: "notes.pdf", mime: "application/pdf", size: 1000 }), p);
    expect(await doc.json()).toEqual({ asset_id: ASSET, kind: "document", upload: { method: "PUT", url: "https://project.supabase.co/upload/sign" } });
    expect(state.calls).toContainEqual(["sign", "content-documents", "a/b.pdf"]);
    const wrong = await lessons.uploads.POST(send("POST", `/${LESSON}/uploads`, { asset_id: ASSET, kind: "document", name: "x.exe", mime: "application/x-msdownload", size: 1000 }), p);
    expect(await wrong.json()).toMatchObject({ error: { code: "CONTENT_REJECTED", message: "Choose a supported document up to 25 MB." } });
    const assetParams = { academyId: ACADEMY, assetId: ASSET };
    const done = await assets.POST(new Request(`http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}/assets/${ASSET}`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ action: "complete" }) }), assetParams);
    expect(await done.json()).toEqual({ id: ASSET, status: "ready" });
    expect(rpcArgs("complete_content_document")).toEqual({ p_academy_id: ACADEMY, p_asset_id: ASSET });
    state.asset = { ...state.asset!, kind: "video", status: "processing", provider_asset_id: VIDEO };
    const status = await assets.GET(new Request(`http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}/assets/${ASSET}`, { headers: auth }), assetParams);
    expect(await status.json()).toMatchObject({ id: ASSET, status: "processing" });
  });

  it("answers video setup problems as definitive refusals with the message, and provider outages as retryable", async () => {
    const body = { asset_id: ASSET, kind: "video", name: "intro.mp4", mime: "video/mp4", size: 1024 };
    state.videoError = "Video uploads are not configured. Ask a manager to check Bunny Stream setup.";
    const missing = await lessons.uploads.POST(send("POST", `/${LESSON}/uploads`, body), p);
    expect(missing.status).toBe(422);
    expect(await missing.json()).toMatchObject({ error: { code: "CONTENT_REJECTED", message: "Video uploads are not configured. Ask a manager to check Bunny Stream setup." } });
    state.videoError = "The video provider is unavailable. Please retry.";
    expect((await lessons.uploads.POST(send("POST", `/${LESSON}/uploads`, body), p)).status).toBe(500);
  });

  it("lists the open year's catalog in authored order with permission hints", async () => {
    state.workspace = {
      userId: "user-1", manager: false, labelIds: {}, schedules: {}, levelNames: { g10: "Grade 10" }, historicalTracks: [], trackYearLabels: [],
      years: [{ id: "old", start_year: 2025, closed_at: "2026-06-01" }, { id: YEAR, start_year: 2026, closed_at: null }],
      programs: [{ id: "p", academic_year_id: YEAR, level_id: "g10", track_id: null }, { id: "q", academic_year_id: "old", level_id: "g10", track_id: null }],
      sections: [{ id: "s", program_id: "p", name: "Algebra", require_lesson_order: true, artwork: "physics/prism", artwork_color: "#124abc" }],
      placements: [{ program_id: "p", lesson_id: null, section_id: "s", parent_section_id: null, position: 0 }, { program_id: "p", lesson_id: LESSON, section_id: null, parent_section_id: "s", position: 0 }],
      lessons: [
        { id: LESSON, program_id: "p", state: "published", review_requested_at: "2026-12-10T00:00:00Z", version: 5, published_version: 4, published_revision: 2, created_by: "user-1", draft: { title: "Linear equations", accessDays: 7, items: [] }, updated_at: "x" },
        { id: "other", program_id: "q", state: "draft", review_requested_at: null, version: 1, published_version: 0, published_revision: 0, created_by: "user-2", draft: { title: "Old", accessDays: 7, items: [] }, updated_at: "x" },
      ],
    };
    const response = await lessons.lessons.GET(new Request(`${base}?status=review&q=alg`, { headers: auth }), { academyId: ACADEMY });
    const json = await response.json();
    expect(json.academic_year).toEqual({ id: YEAR, start_year: 2026, closed: false });
    expect(json.lessons).toHaveLength(1);
    expect(json.sections[0]).toMatchObject({ artwork: "physics/prism", artwork_color: "#124abc" });
    expect(json.lessons[0]).toMatchObject({ artwork: "physics/prism", artwork_color: "#124abc" });
    expect(json.lessons[0]).toMatchObject({ id: LESSON, in_review: true, section_path: ["Algebra"], changed: true, mine: true, actions: { edit: true, submit: true, publish: false } });
    expect((await lessons.lessons.GET(new Request(`${base}?status=bogus`, { headers: auth }), { academyId: ACADEMY })).status).toBe(400);
    // The catalog reads one year (the requested one, else the default), never every year's lessons.
    const workspace = state.workspace as { lessons: { artwork?: string }[] };
    workspace.lessons[0].artwork = "physics/atom";
    const own = await lessons.lessons.GET(new Request(`${base}?year=${YEAR}`, { headers: auth }), { academyId: ACADEMY });
    expect((await own.json()).lessons[0]).toMatchObject({ artwork: "physics/atom", artwork_color: null });
    expect(state.calls.filter((c) => c[0] === "workspace")).toEqual([["workspace", { year: null }], ["workspace", { year: YEAR }]]);
  });
});
