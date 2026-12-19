import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co"));

const state = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], result: { data: null as unknown, error: null as unknown } }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/after-response", () => ({ afterResponse: () => undefined }));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push([name, args]);
        return state.result;
      },
      storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: `https://signed/${path}`, error: null })) }) }) },
    },
  } : null,
  cookieAuthority: async () => null,
}));

import { concern, concerns, creationLinkCandidates, direct, linkCandidates, messages, settlement } from "./v1";

const A = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";
const K = "33333333-3333-4333-8333-333333333333";
const auth = { authorization: "Bearer aaa.bbb.ccc" };

beforeEach(() => { state.calls = []; state.result = { data: null, error: null }; });

describe("concerns v1", () => {
  it("requires a bearer token", async () => {
    expect((await concern.GET(new Request("http://x/"), { academyId: A, concernId: C })).status).toBe(401);
  });

  it("answers 404 for a non-UUID path id without calling the database", async () => {
    const response = await concern.GET(new Request("http://x/", { headers: auth }), { academyId: A, concernId: "nope" });
    expect(response.status).toBe(404);
    expect(state.calls).toEqual([]);
  });

  it("returns snake_case detail with signed avatar URLs instead of storage paths", async () => {
    state.result = { data: {
      id: C, title: "T", status: "ongoing", createdAt: "t", createdBy: "u", settledAt: null, outcome: null, lastSeq: 1, muted: false,
      version: 1, settledBy: null, settledByName: null, canManage: true,
      participants: [{ userId: "u", name: "N", avatarPath: "u/a.webp", lastReadSeq: 1, readAt: null }],
    }, error: null };
    const response = await concern.GET(new Request("http://x/", { headers: auth }), { academyId: A, concernId: C });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ can_manage: true, participants: [{ user_id: "u", avatar_url: "https://signed/u/a.webp" }] });
    expect(JSON.stringify(body)).not.toContain("avatar_path");
  });

  it("uses Idempotency-Key as the lifecycle request id and maps a stale version to 409", async () => {
    const request = () => new Request("http://x/", {
      method: "POST", headers: { ...auth, "content-type": "application/json", "idempotency-key": K }, body: JSON.stringify({ outcome: "Done", expected_version: 2 }),
    });
    state.result = { data: null, error: { code: "P0001", message: "stale" } };
    const response = await settlement.POST(request(), { academyId: A, concernId: C });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("CONCERN_STALE");
    expect(state.calls[0]).toEqual(["settle_concern", { p_academy_id: A, p_concern_id: C, p_outcome: "Done", p_expected_version: 2, p_request_id: K }]);

    const missing = await settlement.POST(new Request("http://x/", { method: "POST", headers: auth }), { academyId: A, concernId: C });
    expect(missing.status).toBe(400);
  });

  it("sends message records as references and searches assessments as one picker kind", async () => {
    const record = { kind: "assignment", id: K };
    state.result = { data: { id: K, concernId: C, seq: 3, revision: 3, authorId: "user-1", authorName: null, body: null, mentions: [], createdAt: "t", editedAt: null, deletedAt: null,
      replyTo: null, reactions: [], attachments: [], records: [{ ...record, label: "Essay", info: "Grade 11", destination: K, assessment: "assignment" }] }, error: null };
    const response = await messages.POST(new Request("http://x/", { method: "POST", headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ message_id: K, body: null, records: [record] }) }), { academyId: A, concernId: C });
    expect(response.status).toBe(200);
    expect((await response.json()).records[0]).toMatchObject({ kind: "assignment", label: "Essay", assessment: "assignment" });
    expect(state.calls[0]).toEqual(["send_concern_message", expect.objectContaining({ p_body: null, p_records: [record] })]);
    state.result = { data: [], error: null };
    expect((await linkCandidates.GET(new Request("http://x/?kind=assessment&q=essay", { headers: auth }), { academyId: A, concernId: C })).status).toBe(200);
    expect(state.calls[1]).toEqual(["concern_link_candidates", { p_academy_id: A, p_concern_id: C, p_kind: "assessment", p_query: "essay" }]);
    state.result = { data: null, error: { code: "P0001", message: "record_unavailable" } };
    const refused = await messages.POST(new Request("http://x/", { method: "POST", headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ message_id: K, body: "Hi", records: [record] }) }), { academyId: A, concernId: C });
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.code).toBe("RECORD_UNAVAILABLE");
  });

  it("starts a private chat with the caller's ids and answers the chat it landed in; refusals map to codes", async () => {
    const U = "44444444-4444-4444-8444-444444444444";
    const M = "55555555-5555-4555-8555-555555555555";
    const message = { id: M, concernId: C, seq: 1, revision: 1, authorId: "user-1", authorName: "Me", body: "Hi", mentions: [], createdAt: "2026-12-14T09:00:00Z",
      editedAt: null, deletedAt: null, replyTo: null, reactions: [], attachments: [] };
    const send = (body: unknown) => direct.POST(new Request("http://x/", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body) }), { academyId: A });
    state.result = { data: { concernId: C, academyId: A, message }, error: null };
    const response = await send({ concern_id: C, message_id: M, user_id: U, body: "Hi", mentions: [] });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ concern_id: C, academy_id: A, message: { id: M, body: "Hi" } });
    expect(state.calls[0]).toEqual(["start_direct_concern", { p_academy_id: A, p_concern_id: C, p_message_id: M, p_user_id: U, p_body: "Hi", p_mentions: [] }]);
    state.result = { data: null, error: { code: "P0001", message: "forbidden" } };
    expect((await send({ concern_id: C, message_id: M, user_id: U, body: "Hi", mentions: [] })).status).toBe(403);
    expect((await send({ concern_id: C, message_id: M, body: "Hi" })).status).toBe(400);
    expect((await direct.POST(new Request("http://x/", { method: "POST" }), { academyId: A })).status).toBe(401);
  });

  it("searches pre-creation link candidates with null concern id, bearer auth, academy scoping and strict validation", async () => {
    // Missing, invalid, and mixed cookie+bearer authentication are refused before hitting the database.
    expect((await creationLinkCandidates.GET(new Request("http://x/?kind=student"), { academyId: A })).status).toBe(401);
    expect((await creationLinkCandidates.GET(new Request("http://x/?kind=student", { headers: { authorization: "Bearer bad.token.here" } }), { academyId: A })).status).toBe(401);
    const mixed = await creationLinkCandidates.GET(
      new Request("http://x/?kind=student", { headers: { ...auth, cookie: "edra-auth-v1=session" } }),
      { academyId: A },
    );
    expect(mixed.status).toBe(400);
    expect((await mixed.json()).error.code).toBe("AMBIGUOUS_AUTHENTICATION");

    // Non-UUID academy id answers 404 before any database call.
    expect((await creationLinkCandidates.GET(new Request("http://x/?kind=student", { headers: auth }), { academyId: "nope" })).status).toBe(404);

    // Invalid kind or overlong query answers 400 INVALID_REQUEST before any database call.
    for (const url of [
      "http://x/",
      "http://x/?kind=assignment",
      "http://x/?kind=exam",
      "http://x/?kind=submission",
      "http://x/?kind=result",
      "http://x/?kind=quiz",
      `http://x/?kind=student&q=${"a".repeat(201)}`,
    ]) {
      const bad = await creationLinkCandidates.GET(new Request(url, { headers: auth }), { academyId: A });
      expect(bad.status).toBe(400);
      expect((await bad.json()).error.code).toBe("INVALID_REQUEST");
    }
    expect(state.calls).toEqual([]);

    // Valid query trims `q`, defaults missing `q` to "", passes null concern id with academy scoping, and returns snake_case { items }.
    state.result = {
      data: [{
        kind: "content_lesson", id: K, label: "Optics", level: "Grade 9", artwork: "abstract/eclipse",
        artworkColor: "#334455", groupName: null, destination: K,
      }],
      error: null,
    };
    const okResponse = await creationLinkCandidates.GET(
      new Request("http://x/?kind=content_lesson&q=%20Optics%20", { headers: auth }),
      { academyId: A },
    );
    expect(okResponse.status).toBe(200);
    expect(await okResponse.json()).toEqual({
      items: [{
        kind: "content_lesson", id: K, label: "Optics", level: "Grade 9", artwork: "abstract/eclipse",
        artwork_color: "#334455", group_name: null, destination: K,
      }],
    });
    expect(state.calls[0]).toEqual(["concern_link_candidates", {
      p_academy_id: A, p_concern_id: null, p_kind: "content_lesson", p_query: "Optics",
    }]);

    state.result = { data: [], error: null };
    expect((await creationLinkCandidates.GET(new Request("http://x/?kind=assessment", { headers: auth }), { academyId: A })).status).toBe(200);
    expect(state.calls[1]).toEqual(["concern_link_candidates", {
      p_academy_id: A, p_concern_id: null, p_kind: "assessment", p_query: "",
    }]);

    // Non-manager / suspended / cross-academy refusal from Postgres (42501) maps to 403 FORBIDDEN.
    state.result = { data: null, error: { code: "42501", message: "forbidden" } };
    const denied = await creationLinkCandidates.GET(
      new Request("http://x/?kind=student&q=am", { headers: auth }),
      { academyId: A },
    );
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe("FORBIDDEN");

    // Existing concern-specific candidate route still requires a UUID concern id and forwards non-null p_concern_id.
    expect((await linkCandidates.GET(new Request("http://x/?kind=student", { headers: auth }), { academyId: A, concernId: "not-a-uuid" })).status).toBe(404);
    const concernDenied = await linkCandidates.GET(
      new Request("http://x/?kind=student", { headers: auth }),
      { academyId: A, concernId: C },
    );
    expect(concernDenied.status).toBe(403);
    expect(state.calls.at(-1)).toEqual(["concern_link_candidates", {
      p_academy_id: A, p_concern_id: C, p_kind: "student", p_query: "",
    }]);
  });

  it("creates formal concerns with distinct records atomically and enforces limits and error mapping", async () => {
    const M = "55555555-5555-4555-8555-555555555555";
    const U = "44444444-4444-4444-8444-444444444444";
    const makeId = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const post = (body: unknown) => concerns.POST(
      new Request("http://x/", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body) }),
      { academyId: A },
    );
    const base = { concern_id: C, message_id: M, title: "Exam check", body: "Please review", participant_ids: [U], whole_team: false, mentions: [] };
    const opening = { id: M, concernId: C, seq: 1, revision: 1, authorId: "user-1", authorName: "Me", body: "Please review", mentions: [], createdAt: "2026-12-18T10:00:00Z", editedAt: null, deletedAt: null, replyTo: null, reactions: [], attachments: [], records: [] };

    // Up to 50 distinct refs use create_concern_with_records in one transaction.
    const fifty = Array.from({ length: 50 }, (_, i) => ({ kind: "student", id: makeId(i + 1) }));
    state.result = { data: { concernId: C, message: opening }, error: null };
    const created = await post({ ...base, records: fifty });
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject({ concern_id: C, message: { id: M } });
    expect(state.calls[0]).toEqual(["create_concern_with_records", expect.objectContaining({
      p_academy_id: A, p_concern_id: C, p_message_id: M, p_records: fifty,
    })]);

    // Retry with identical ids and records calls the same atomic RPC cleanly.
    const retried = await post({ ...base, records: fifty });
    expect(retried.status).toBe(200);
    expect(state.calls[1]).toEqual(state.calls[0]);

    // Duplicate refs (case-insensitive) or > 50 refs are rejected before any database call.
    const beforeInvalid = state.calls.length;
    expect((await post({ ...base, records: [{ kind: "student", id: K }, { kind: "student", id: K.toUpperCase() }] })).status).toBe(400);
    expect((await post({ ...base, records: [...fifty, { kind: "student", id: makeId(51) }] })).status).toBe(400);
    expect(state.calls.length).toBe(beforeInvalid);

    // Unavailable record maps to 409 RECORD_UNAVAILABLE.
    state.result = { data: null, error: { code: "P0001", message: "record_unavailable" } };
    const unavailable = await post({ ...base, records: [{ kind: "student", id: K }] });
    expect(unavailable.status).toBe(409);
    expect((await unavailable.json()).error.code).toBe("RECORD_UNAVAILABLE");
  });
});
