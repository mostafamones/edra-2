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

import { concern, linkCandidates, messages, settlement } from "./v1";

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
    const record = { kind: "submission", id: K };
    state.result = { data: { id: K, concernId: C, seq: 3, revision: 3, authorId: "user-1", authorName: null, body: null, mentions: [], createdAt: "t", editedAt: null, deletedAt: null,
      replyTo: null, reactions: [], attachments: [], records: [{ ...record, label: "Essay", info: "Sara", destination: A, assessment: "assignment", student: C }] }, error: null };
    const response = await messages.POST(new Request("http://x/", { method: "POST", headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ message_id: K, body: null, records: [record] }) }), { academyId: A, concernId: C });
    expect(response.status).toBe(200);
    expect((await response.json()).records[0]).toMatchObject({ kind: "submission", label: "Essay", assessment: "assignment" });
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
});
