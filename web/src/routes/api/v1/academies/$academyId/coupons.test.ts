import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
});

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const YEAR = "33333333-3333-4333-8333-333333333333";
const OLD_YEAR = "44444444-4444-4444-8444-444444444444";
const TYPE = "55555555-5555-4555-8555-555555555555";
const BATCH = "66666666-6666-4666-8666-666666666666";
const COUPON = "77777777-7777-4777-8777-777777777777";
const KEY = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type Call = [string, ...unknown[]];
const state = vi.hoisted(() => ({
  /** Role per academy; a missing academy is not a membership. */
  roles: {} as Record<string, string>,
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  calls: [] as Call[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token !== "aaa.bbb.ccc" ? null : {
    userId: "user-1",
    db: {
      rpc: async (name: string, args: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push(["rpc", name, args]);
        return state.rpc[name] ?? { data: null, error: null };
      },
      from: () => {
        let academy = "";
        const chain: Record<string, unknown> = {};
        chain.select = () => chain;
        chain.is = () => chain;
        chain.eq = (column: string, value: string) => { if (column === "academy_id") academy = value; return chain; };
        chain.maybeSingle = async () => ({ data: state.roles[academy] ? { role: state.roles[academy] } : null, error: null });
        return chain;
      },
    },
  },
  cookieAuthority: async () => null,
}));

import * as coupons from "@/lib/api/adapters/v1/academies/[academyId]/coupons/handler.server";

const auth = { authorization: "Bearer aaa.bbb.ccc" };
const base = `http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}/coupons`;
const p = { academyId: ACADEMY };
const send = (method: string, path: string, body?: unknown, key: string | null = KEY) =>
  new Request(`${base}${path}`, { method, headers: { ...auth, "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = auth) => new Request(`${base}${path}`, { headers });
const rpcArgs = (name: string) => state.calls.find((c) => c[0] === "rpc" && c[1] === name)?.[2] as Record<string, unknown> | undefined;
const rpcNames = () => state.calls.map((c) => c[1]);
const fail = (message: string) => ({ data: null, error: { message } });
const errorOf = async (response: Response) => (await response.json()).error as { code: string; message: string };

const OPTIONS = {
  programs: [
    { id: YEAR, yearId: YEAR, year: 2026, closed: false, levelId: null, level: null, trackId: null, track: null },
    { id: OLD_YEAR, yearId: OLD_YEAR, year: 2025, closed: true, levelId: null, level: null, trackId: null, track: null },
  ],
  types: [
    { id: TYPE, programId: null, yearId: YEAR, levelId: null, trackId: null, name: "Revision", prefix: "REV", isDefault: false, allTracks: true, color: "rose" },
    { id: KEY, programId: null, yearId: OLD_YEAR, levelId: null, trackId: null, name: "Old", prefix: "OLD", isDefault: true, allTracks: true },
  ],
};

beforeEach(() => {
  state.roles = { [ACADEMY]: "instructor" };
  state.rpc = {};
  state.calls = [];
});

describe("coupon types", () => {
  it("lists the open year's types with a not-yet-created Regular default first", async () => {
    state.rpc.get_content_coupon_options = { data: OPTIONS, error: null };
    state.rpc.get_content_coupon_stock = { data: [{ type_id: TYPE, unused: 12, available: 4 }], error: null };
    const response = await coupons.types.GET(get("/types"), p);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      manager: false,
      year: { id: YEAR, start_year: 2026 },
      types: [
        { id: null, name: "Regular", prefix: "REG", is_default: true, color: null, unused: 0, available: 0 },
        { id: TYPE, name: "Revision", prefix: "REV", is_default: false, color: "rose", unused: 12, available: 4 },
      ],
    });
    expect(rpcArgs("get_content_coupon_stock")).toEqual({ p_academy_id: ACADEMY, p_year_id: YEAR });
  });

  it("has no year or types when every year is closed", async () => {
    state.rpc.get_content_coupon_options = { data: { ...OPTIONS, programs: [OPTIONS.programs[1]] }, error: null };
    expect(await (await coupons.types.GET(get("/types"), p)).json()).toMatchObject({ year: null, types: [] });
    expect(rpcNames()).not.toContain("get_content_coupon_stock");
  });

  it("denies another academy, suspended or missing memberships and bad tokens before any RPC", async () => {
    state.roles = { [OTHER]: "owner" };
    expect((await coupons.types.GET(get("/types"), p)).status).toBe(403);
    expect((await coupons.batches.GET(get("/batches"), p)).status).toBe(403);
    expect((await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: null, quantity: 5 }), p)).status).toBe(403);
    expect((await coupons.types.GET(get("/types", { authorization: "Bearer x.y.z" }), p)).status).toBe(401);
    expect((await coupons.types.GET(get("/types", { ...auth, cookie: "edra-auth-v1=1" }), p)).status).toBe(400);
    expect(rpcNames()).toEqual([]);
    expect((await coupons.types.GET(get("/types"), { academyId: "not-a-uuid" })).status).toBe(404);
  });

  it("keeps type management to Owners, Head Admins and Admins", async () => {
    const commands = [
      () => coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: "Revision", prefix: "rev" }), p),
      () => coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { name: "Revision 2" }), { ...p, typeId: TYPE }),
      () => coupons.removal.POST(send("POST", `/types/${TYPE}/delete`), { ...p, typeId: TYPE }),
    ];
    for (const command of commands) {
      const response = await command();
      expect(response.status).toBe(403);
      expect((await errorOf(response)).message).toContain("Owners, Head Admins and Admins");
    }
    expect(rpcNames()).toEqual([]);
  });

  it("creates a type under the key, normalizing the prefix", async () => {
    state.roles = { [ACADEMY]: "head_admin" };
    state.rpc.create_academy_coupon_type = { data: { id: KEY }, error: null };
    const response = await coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: " Revision ", prefix: " rev " }), p);
    expect(await response.json()).toEqual({ id: KEY });
    expect(rpcArgs("create_academy_coupon_type")).toEqual({ p_academy_id: ACADEMY, p_year_id: YEAR, p_name: "Revision", p_prefix: "REV", p_request_id: KEY });
  });

  it("validates names, prefixes and the key, and maps duplicate, in-use and closed-year refusals", async () => {
    state.roles = { [ACADEMY]: "admin" };
    expect((await coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: "R", prefix: "R1" }), p)).status).toBe(400);
    expect((await coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: "", prefix: "REV" }), p)).status).toBe(400);
    expect((await coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: "R", prefix: "REV" }, null), p)).status).toBe(400);
    expect(rpcNames()).toEqual([]);
    state.rpc.create_academy_coupon_type = fail("coupon_type_exists");
    const taken = await coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: "Revision", prefix: "REV" }), p);
    expect(taken.status).toBe(409);
    expect((await errorOf(taken)).code).toBe("COUPON_TYPE_EXISTS");
    state.rpc.create_academy_coupon_type = fail("year_closed");
    expect((await errorOf(await coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: "Revision", prefix: "REV" }), p))).code).toBe("YEAR_CLOSED");
    state.rpc.delete_content_coupon_type = fail("coupon_type_in_use");
    const used = await coupons.removal.POST(send("POST", `/types/${TYPE}/delete`), { ...p, typeId: TYPE });
    expect(used.status).toBe(409);
    expect(await errorOf(used)).toMatchObject({ code: "COUPON_TYPE_IN_USE", message: expect.stringContaining("Lessons still use") });
  });

  it("renames or changes one field per command, including the not-yet-created default's prefix", async () => {
    state.roles = { [ACADEMY]: "owner" };
    expect(await (await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { name: "Revision 2" }), { ...p, typeId: TYPE })).json()).toEqual({ name: "Revision 2" });
    expect(rpcArgs("rename_content_coupon_type")).toEqual({ p_academy_id: ACADEMY, p_type_id: TYPE, p_name: "Revision 2", p_request_id: KEY });
    expect(await (await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { prefix: "rv" }), { ...p, typeId: TYPE })).json()).toEqual({ prefix: "RV" });
    expect(rpcArgs("change_content_coupon_prefix")).toEqual({ p_academy_id: ACADEMY, p_type_id: TYPE, p_prefix: "RV", p_request_id: KEY });
    await coupons.type.PATCH(send("PATCH", "/types/default", { prefix: "REGU", year_id: YEAR }), { ...p, typeId: "default" });
    expect(rpcArgs("change_academy_default_prefix")).toEqual({ p_academy_id: ACADEMY, p_year_id: YEAR, p_prefix: "REGU", p_request_id: KEY });
    state.calls = [];
    expect((await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { name: "A", prefix: "AB" }), { ...p, typeId: TYPE })).status).toBe(400);
    expect((await coupons.type.PATCH(send("PATCH", "/types/default", { name: "A", year_id: YEAR }), { ...p, typeId: "default" })).status).toBe(400);
    expect((await coupons.type.PATCH(send("PATCH", "/types/default", { prefix: "AB" }), { ...p, typeId: "default" })).status).toBe(400);
    expect((await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { prefix: "AB", year_id: YEAR }), { ...p, typeId: TYPE })).status).toBe(400);
    expect((await coupons.removal.POST(send("POST", "/types/default/delete"), { ...p, typeId: "default" })).status).toBe(404);
    expect(rpcNames()).toEqual([]);
  });
});

describe("coupon batches", () => {
  it("pages the academy-wide batches of a year, searched and filtered by prefix", async () => {
    state.rpc.get_content_coupon_batches = { data: { manager: false, hasMore: true, batches: [
      { id: BATCH, created_at: "2026-12-01T10:00:00Z", prefix: "REG", quantity: 10, type_name: "Regular", level: null, track: null, created_by_name: "Nour", closed: false, redeemed: 2, revoked: 1 },
    ] }, error: null };
    const json = await (await coupons.batches.GET(get(`/batches?year_id=${YEAR}&q=ab7k&prefix=REG&page=2`), p)).json();
    expect(json).toEqual({ manager: false, page: 2, page_size: 25, has_more: true, batches: [
      { id: BATCH, created_at: "2026-12-01T10:00:00Z", prefix: "REG", quantity: 10, type_name: "Regular", created_by_name: "Nour", closed: false, redeemed: 2, revoked: 1 },
    ] });
    expect(rpcArgs("get_content_coupon_batches")).toEqual({ p_academy_id: ACADEMY, p_year_id: YEAR, p_academy_wide: true, p_prefix: "REG", p_search: "ab7k", p_offset: 50 });
    for (const query of ["?page=-1", "?prefix=reg", "?year_id=x", `?q=${"a".repeat(101)}`]) expect((await coupons.batches.GET(get(`/batches${query}`), p)).status).toBe(400);
  });

  it("reads a batch's codes with their original prefix and display form", async () => {
    state.rpc.get_content_coupon_batch = { data: { manager: true, codes: [
      { id: COUPON, code: "AB7K9M3R", prefix: "OLD", status: "redeemed", redeemed_at: "2026-12-02T10:00:00Z", student_name: "Laila", unit_title: "Waves" },
      { id: KEY, code: "CD7K9M3R", prefix: "OLD", status: "unused", redeemed_at: null, student_name: null, lesson_title: null, copied_at: "2026-12-03T09:00:00Z" },
    ] }, error: null };
    const json = await (await coupons.batch.GET(get(`/batches/${BATCH}`), { ...p, batchId: BATCH })).json();
    expect(json).toEqual({ manager: false, codes: [
      { id: COUPON, code: "AB7K9M3R", prefix: "OLD", display_code: "OLD-AB7K-9M3R", status: "redeemed", redeemed_at: "2026-12-02T10:00:00Z", student_name: "Laila", lesson_title: "Waves", copied_at: null },
      { id: KEY, code: "CD7K9M3R", prefix: "OLD", display_code: "OLD-CD7K-9M3R", status: "unused", redeemed_at: null, student_name: null, lesson_title: null, copied_at: "2026-12-03T09:00:00Z" },
    ] });
    expect(rpcArgs("get_content_coupon_batch")).toEqual({ p_academy_id: ACADEMY, p_batch_id: BATCH });
  });

  it("answers NOT_FOUND for a batch of another academy without revealing it", async () => {
    state.rpc.get_content_coupon_batch = fail("validation");
    const response = await coupons.batch.GET(get(`/batches/${BATCH}`), { ...p, batchId: BATCH });
    expect(response.status).toBe(404);
    expect(Object.keys(await response.json())).toEqual(["error"]);
  });

  it("generates one batch keyed by the Idempotency-Key and returns no codes", async () => {
    state.rpc.generate_content_coupons = { data: { batchId: KEY, codes: [{ id: COUPON, code: "AB7K9M3R" }, { id: BATCH, code: "CD7K9M3R" }] }, error: null };
    const response = await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 2 }), p);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ batch_id: KEY, quantity: 2 });
    expect(text).not.toContain("AB7K9M3R");
    expect(rpcArgs("generate_content_coupons")).toEqual({ p_academy_id: ACADEMY, p_type_id: TYPE, p_quantity: 2, p_request_id: KEY });
  });

  it("generates the academy Regular of a year when no type is named", async () => {
    state.rpc.generate_academy_default_coupons = { data: { batchId: KEY, codes: [{ id: COUPON, code: "AB7K9M3R" }] }, error: null };
    expect(await (await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: null, quantity: 1 }), p)).json()).toEqual({ batch_id: KEY, quantity: 1 });
    expect(rpcArgs("generate_academy_default_coupons")).toEqual({ p_academy_id: ACADEMY, p_year_id: YEAR, p_quantity: 1, p_request_id: KEY });
  });

  it("refuses missing keys, bad quantities, reused keys and closed years", async () => {
    expect((await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 2 }, null), p)).status).toBe(400);
    expect((await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 1001 }), p)).status).toBe(400);
    expect((await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 0 }), p)).status).toBe(400);
    expect((await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 1.5 }), p)).status).toBe(400);
    expect(rpcNames()).toEqual([]);
    state.rpc.generate_content_coupons = fail("request_conflict");
    expect((await errorOf(await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 3 }), p))).code).toBe("IDEMPOTENCY_CONFLICT");
    state.rpc.generate_content_coupons = fail("year_closed");
    expect((await errorOf(await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 3 }), p))).code).toBe("YEAR_CLOSED");
    state.rpc.generate_content_coupons = fail("unavailable");
    const exhausted = await coupons.batches.POST(send("POST", "/batches", { year_id: YEAR, type_id: TYPE, quantity: 3 }), p);
    expect(exhausted.status).toBe(500);
    expect((await errorOf(exhausted)).message).toContain("same Idempotency-Key");
  });
});

describe("coupon revocation", () => {
  it("lets managers revoke an unused code under the key; instructors cannot", async () => {
    const revoke = () => coupons.revoke.POST(send("POST", `/codes/${COUPON}/revoke`), { ...p, couponId: COUPON });
    expect((await revoke()).status).toBe(403);
    expect(rpcNames()).toEqual([]);
    state.roles = { [ACADEMY]: "admin" };
    expect(await (await revoke()).json()).toEqual({ revoked: true });
    expect(rpcArgs("revoke_content_coupon")).toEqual({ p_academy_id: ACADEMY, p_coupon_id: COUPON, p_request_id: KEY });
    state.rpc.revoke_content_coupon = fail("code_unavailable");
    const redeemed = await revoke();
    expect(redeemed.status).toBe(409);
    expect((await errorOf(redeemed)).code).toBe("COUPON_UNAVAILABLE");
    expect((await coupons.revoke.POST(send("POST", `/codes/${COUPON}/revoke`, undefined, null), { ...p, couponId: COUPON })).status).toBe(400);
  });
});

describe("coupon type colors", () => {
  it("sets a color per command for managers, including the not-yet-created default", async () => {
    state.roles = { [ACADEMY]: "admin" };
    expect(await (await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { color: "teal" }), { ...p, typeId: TYPE })).json()).toEqual({ color: "teal" });
    expect(rpcArgs("set_content_coupon_type_color")).toEqual({ p_academy_id: ACADEMY, p_type_id: TYPE, p_year_id: null, p_color: "teal" });
    state.calls = [];
    await coupons.type.PATCH(send("PATCH", "/types/default", { color: null, year_id: YEAR }), { ...p, typeId: "default" });
    expect(rpcArgs("set_content_coupon_type_color")).toEqual({ p_academy_id: ACADEMY, p_type_id: null, p_year_id: YEAR, p_color: null });
    state.calls = [];
    expect((await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { color: "purple" }), { ...p, typeId: TYPE })).status).toBe(400);
    expect((await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { color: "teal", name: "A" }), { ...p, typeId: TYPE })).status).toBe(400);
    expect(rpcNames()).toEqual([]);
    state.roles = { [ACADEMY]: "instructor" };
    expect((await coupons.type.PATCH(send("PATCH", `/types/${TYPE}`, { color: "teal" }), { ...p, typeId: TYPE })).status).toBe(403);
  });

  it("stores a new type's color after creating it", async () => {
    state.roles = { [ACADEMY]: "owner" };
    state.rpc.create_academy_coupon_type = { data: { id: KEY }, error: null };
    expect(await (await coupons.types.POST(send("POST", "/types", { year_id: YEAR, name: "Revision", prefix: "REV", color: "amber" }), p)).json()).toEqual({ id: KEY });
    expect(rpcArgs("set_content_coupon_type_color")).toEqual({ p_academy_id: ACADEMY, p_type_id: KEY, p_year_id: YEAR, p_color: "amber" });
  });
});

describe("coupon distribution", () => {
  const issue = (body: unknown = {}, key: string | null = KEY) => coupons.issue.POST(send("POST", `/types/${TYPE}/issue`, body, key), { ...p, typeId: TYPE });

  it("copies the next code of a type for any staff member, under the key", async () => {
    state.rpc.issue_content_coupon = { data: { coupon_id: COUPON, reused: false, code: "AB7K9M3R", prefix: "REV", batch_id: BATCH }, error: null };
    expect(await (await issue()).json()).toEqual({ reuse_required: false, coupon: { id: COUPON, batch_id: BATCH, display_code: "REV-AB7K-9M3R", reused: false } });
    expect(rpcArgs("issue_content_coupon")).toEqual({ p_academy_id: ACADEMY, p_type_id: TYPE, p_reuse: false, p_request_id: KEY });
  });

  it("asks before reusing once every unused code was copied, and reuses when confirmed", async () => {
    state.rpc.issue_content_coupon = { data: { reuse_required: true, unused: 3 }, error: null };
    expect(await (await issue()).json()).toEqual({ reuse_required: true, unused: 3 });
    state.calls = [];
    state.rpc.issue_content_coupon = { data: { coupon_id: COUPON, reused: true, code: "AB7K9M3R", prefix: "REV", batch_id: BATCH }, error: null };
    expect((await (await issue({ reuse: true })).json()).coupon.reused).toBe(true);
    expect(rpcArgs("issue_content_coupon")).toMatchObject({ p_reuse: true });
  });

  it("refuses bad input before any RPC and maps an empty type to COUPON_UNAVAILABLE", async () => {
    expect((await issue({}, null)).status).toBe(400);
    expect((await issue({ reuse: "yes" })).status).toBe(400);
    expect((await coupons.issue.POST(send("POST", "/types/default/issue", {}), { ...p, typeId: "default" })).status).toBe(404);
    expect(rpcNames()).toEqual([]);
    state.rpc.issue_content_coupon = fail("code_unavailable");
    const empty = await issue();
    expect(empty.status).toBe(409);
    expect((await errorOf(empty)).code).toBe("COUPON_UNAVAILABLE");
  });

  it("records codes copied outside the rotation", async () => {
    const mark = (body: unknown, key: string | null = KEY) => coupons.copied.POST(send("POST", "/codes/copied", body, key), p);
    state.rpc.mark_content_coupons_copied = { data: { copied: 2 }, error: null };
    expect(await (await mark({ coupon_ids: [COUPON, KEY] })).json()).toEqual({ copied: 2 });
    expect(rpcArgs("mark_content_coupons_copied")).toEqual({ p_academy_id: ACADEMY, p_coupon_ids: [COUPON, KEY], p_request_id: KEY });
    state.calls = [];
    expect((await mark({ coupon_ids: [] })).status).toBe(400);
    expect((await mark({ coupon_ids: ["x"] })).status).toBe(400);
    expect((await mark({ coupon_ids: [COUPON] }, null)).status).toBe(400);
    expect(rpcNames()).toEqual([]);
  });
});
