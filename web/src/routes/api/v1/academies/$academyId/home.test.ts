import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co"));

const ACADEMY = "11111111-1111-4111-8111-111111111111";

const state = vi.hoisted(() => ({
  result: { data: null as unknown, error: null as null | { message: string } },
  calls: [] as unknown[][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string, args: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push([name, args]);
        return state.result;
      },
    },
  } : null,
  cookieAuthority: async () => null,
}));

import { GET } from "@/lib/api/adapters/v1/academies/[academyId]/home/handler.server";

const overview = {
  year: 2026, asOf: "2026-12-13T08:00:00Z", attentionCount: 1,
  students: { total: 20, online: 1, levels: [] },
  attention: [{ kind: "assignment", id: "a-1", title: "Quadratics", amount: 3 }],
  today: [],
  watch: [{ id: "r-1", name: "Laila Hassan", level: "Grade 10", score: 42, change: -12, trend: [{ week: "2026-12-06", score: 42, attendance: 50, assignment: 34 }] }],
};

const call = (academyId = ACADEMY, headers: Record<string, string> = { authorization: "Bearer aaa.bbb.ccc" }) =>
  GET(new Request(`http://app.edra.localhost:3000/api/v1/academies/${academyId}/home`, { headers }), { params: Promise.resolve({ academyId }) });

beforeEach(() => {
  state.result = { data: overview, error: null };
  state.calls = [];
});

describe("GET /api/v1/academies/{academyId}/home", () => {
  it("returns the token holder's staff_home projection in snake_case", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(state.calls).toEqual([["staff_home", { p_academy_id: ACADEMY }]]);
    expect(body).toMatchObject({ year: 2026, as_of: "2026-12-13T08:00:00Z", attention_count: 1, watch: [{ name: "Laila Hassan", change: -12 }] });
    // Sections a database has not reported stay absent, never zero.
    expect(body).not.toHaveProperty("attendance");
    expect(body).not.toHaveProperty("assignments");
  });

  it("maps a refused academy to 403 and other failures to 500", async () => {
    state.result = { data: null, error: { message: "forbidden" } };
    expect((await call()).status).toBe(403);
    state.result = { data: null, error: { message: "boom" } };
    expect((await call()).status).toBe(500);
    state.result = { data: { year: "bad" }, error: null };
    expect((await call()).status).toBe(500);
  });

  it("refuses a non-UUID academy before calling the database", async () => {
    expect((await call("not-a-uuid")).status).toBe(404);
    expect(state.calls).toEqual([]);
  });

  it("requires a valid bearer token and rejects mixed cookie authentication", async () => {
    expect((await call(ACADEMY, {})).status).toBe(401);
    expect((await call(ACADEMY, { authorization: "Bearer xxx.yyy.zzz" })).status).toBe(401);
    expect((await call(ACADEMY, { authorization: "Bearer aaa.bbb.ccc", cookie: "edra-auth-v1=x" })).status).toBe(400);
  });
});
