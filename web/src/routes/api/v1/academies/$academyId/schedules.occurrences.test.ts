import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co"));

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const YEAR = "66666666-6666-4666-8666-666666666666";
const SCHEDULE = "22222222-2222-4222-8222-222222222222";
const TOKEN = "aaa.bbb.ccc";

type Write = { op: "upsert" | "delete"; row?: Record<string, unknown>; filters: [string, unknown][] };
const state = vi.hoisted(() => ({
  role: "instructor" as string | null,
  schedule: null as Record<string, unknown> | null,
  writes: [] as Write[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => {
    if (token !== "aaa.bbb.ccc") return null;
    const from = (table: string) => {
      const filters: [string, unknown][] = [];
      const chain: Record<string, unknown> = {};
      for (const name of ["select", "eq", "is"]) {
        chain[name] = (...args: unknown[]) => { if (name === "eq") filters.push([String(args[0]), args[1]]); return chain; };
      }
      chain.maybeSingle = async () => ({
        data: table === "academy_memberships" ? (state.role ? { role: state.role } : null) : table === "schedules" ? state.schedule : null,
        error: null,
      });
      chain.upsert = async (row: Record<string, unknown>) => { state.writes.push({ op: "upsert", row, filters }); return { error: null }; };
      chain.delete = () => {
        const done: Record<string, unknown> = {};
        done.eq = (column: string, value: unknown) => { filters.push([column, value]); return done; };
        done.then = (resolve: (value: unknown) => unknown) => { state.writes.push({ op: "delete", filters }); return resolve({ error: null }); };
        return done;
      };
      return chain;
    };
    return { userId: "user-1", db: { from, rpc: () => Promise.resolve({ data: { allowed: true }, error: null }) } };
  },
  cookieAuthority: async () => null,
}));

import { OPTIONS_OCCURRENCE, PATCH_OCCURRENCE } from "@/lib/api/adapters/v1/academies/[academyId]/schedules/handler.server";

function call(body: unknown, params: Partial<{ academyId: string; scheduleId: string; date: string }> = {}) {
  const all = { academyId: ACADEMY, scheduleId: SCHEDULE, date: "2030-02-03", ...params };
  const url = `http://app.edra.localhost:3000/api/v1/academies/${all.academyId}/schedules/${all.scheduleId}/occurrences/${all.date}`;
  const request = Object.assign(new Request(url, {
    method: "PATCH",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", "idempotency-key": "k-1" },
    body: JSON.stringify(body),
  }), { nextUrl: new URL(url) });
  return PATCH_OCCURRENCE(request as never, all);
}

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
  state.role = "instructor";
  state.schedule = { kind: "one_off", archived_at: null, academic_year_id: YEAR };
  state.writes = [];
});

describe("PATCH /api/v1/academies/{id}/schedules/{id}/occurrences/{date}", () => {
  it("names the occurrence of an instructor's one-off schedule", async () => {
    const response = await call({ name: "  Revision night  " });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ schedule_id: SCHEDULE, occurs_on: "2030-02-03", name: "Revision night" });
    expect(state.writes).toEqual([{
      op: "upsert", filters: [],
      row: { academy_id: ACADEMY, academic_year_id: YEAR, schedule_id: SCHEDULE, occurs_on: "2030-02-03", name: "Revision night" },
    }]);
  });

  it("clears the name when it is empty", async () => {
    const response = await call({ name: "   " });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ name: null });
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]).toMatchObject({ op: "delete", filters: [["academy_id", ACADEMY], ["schedule_id", SCHEDULE], ["occurs_on", "2030-02-03"]] });
  });

  it("lets managers name a recurring schedule but not instructors", async () => {
    state.schedule = { kind: "recurring", archived_at: null, academic_year_id: YEAR };
    expect((await call({ name: "Mock exam" })).status).toBe(403);
    expect(state.writes).toEqual([]);
    state.role = "admin";
    expect((await call({ name: "Mock exam" })).status).toBe(200);
    expect(state.writes).toHaveLength(1);
  });

  it("rejects an archived schedule, an unknown schedule and a suspended member", async () => {
    state.schedule = { kind: "one_off", archived_at: "2030-01-01T00:00:00Z", academic_year_id: YEAR };
    expect((await call({ name: "x" })).status).toBe(403);
    state.schedule = null;
    expect((await call({ name: "x" })).status).toBe(404);
    state.schedule = { kind: "one_off", archived_at: null, academic_year_id: YEAR };
    state.role = null;
    expect((await call({ name: "x" })).status).toBe(403);
    expect(state.writes).toEqual([]);
  });

  it("validates the body, the date and the ids", async () => {
    for (const body of [{}, { name: 5 }, { name: "a".repeat(121) }, null]) expect((await call(body)).status).toBe(400);
    expect((await call({ name: "x" }, { date: "2030-13-40" })).status).toBe(400);
    expect((await call({ name: "x" }, { scheduleId: "nope" })).status).toBe(404);
    expect(state.writes).toEqual([]);
  });

  it("answers preflight for PATCH", async () => {
    const response = OPTIONS_OCCURRENCE(new Request("http://app.edra.localhost:3000/x", { method: "OPTIONS", headers: { origin: "http://app.edra.localhost:3000", "access-control-request-method": "PATCH" } }));
    expect([200, 204]).toContain(response.status);
  });
});
