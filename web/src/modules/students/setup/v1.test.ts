import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ publicEnv: { supabaseUrl: "https://example.supabase.co", supabasePublishableKey: "pk" } }));
const mocks = vi.hoisted(() => ({
  profile: null as Record<string, string | null> | null,
  academies: [] as unknown[],
  filters: [] as unknown[][],
  edge: vi.fn(),
  linkAvailable: true,
}));
vi.mock("@/modules/verification/server", () => ({
  parentLinkAvailable: () => mocks.linkAvailable,
  readParentVerificationFor: async () => ({ ok: true, data: { status: "none" } }),
}));
vi.mock("./onboarding.server", () => ({ callStudentOnboarding: mocks.edge }));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string) => name === "is_staff_account" ? { data: false, error: null }
        : name === "list_my_student_academies" ? { data: mocks.academies, error: null } : { data: { allowed: true }, error: null },
      from: (table: string) => {
        const chain = {
          select: () => chain,
          eq: (...args: unknown[]) => { mocks.filters.push([table, ...args]); return chain; },
          maybeSingle: async () => ({ data: mocks.profile, error: null }),
        };
        return chain;
      },
    },
  } : null,
}));

const v1 = await import("./v1");
const ID = "6f1d2c3b-1111-4222-8333-444455556666";
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const req = (method: string, body?: unknown, headers: Record<string, string> = auth) => new Request("http://learn.edra.localhost:3000/api/v1/student/setup/x", {
  method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.profile = null;
  mocks.academies = [];
  mocks.filters = [];
  mocks.linkAvailable = true;
});

describe("setup step", () => {
  it("reuses verified steps in order", () => {
    expect(v1.setupStep(null, 0)).toBe("parent");
    expect(v1.setupStep({ level_id: null, parent_phone_verified_at: null }, 0)).toBe("parent");
    expect(v1.setupStep({ level_id: null, parent_phone_verified_at: "t" }, 0)).toBe("level");
    expect(v1.setupStep({ level_id: "secondary-1", parent_phone_verified_at: "t" }, 0)).toBe("join");
    expect(v1.setupStep({ level_id: "secondary-1", parent_phone_verified_at: "t" }, 2)).toBe("done");
  });
});

describe("GET /api/v1/student/setup", () => {
  it("reads only the caller's profile and hides an unverified parent number", async () => {
    mocks.profile = { level_id: null, parent_phone: "+201112345678", parent_phone_verified_at: null };
    const response = await v1.setup.GET(req("GET"));
    const body = await response.json();
    expect(body).toMatchObject({ next_step: "parent", parent: { phone: null, verified: false }, level_id: null, parent_methods: ["whatsapp_link", "code"], parent_link: { status: "none" } });
    expect(body.levels).toHaveLength(6);
    expect(body.levels[0]).toEqual({ id: "preparatory-1", stage: "preparatory", label: "First Preparatory" });
    expect(mocks.filters).toEqual([["student_profiles", "user_id", "user-1"]]);
  });

  it("reports a finished setup waiting to join", async () => {
    mocks.profile = { level_id: "secondary-2", parent_phone: "+201112345678", parent_phone_verified_at: "t" };
    mocks.linkAvailable = false;
    const body = await (await v1.setup.GET(req("GET"))).json();
    expect(body).toMatchObject({ next_step: "join", parent: { phone: "+201112345678", verified: true }, level_id: "secondary-2", connected_academy_count: 0, parent_methods: ["code"] });
  });

  it("requires a bearer token", async () => {
    expect((await v1.setup.GET(req("GET", undefined, {}))).status).toBe(401);
  });
});

describe("parent codes and level", () => {
  it("forwards the caller's own token to the trusted onboarding function", async () => {
    mocks.edge.mockResolvedValue({ ok: true, status: 200, body: { challenge: { id: ID, phone: "+201112345678", expiresAt: "e", retryAt: "r" } } });
    const response = await v1.parentCodes.POST(req("POST", { phone: "01112345678" }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: ID, phone: "+201112345678", expires_at: "e", retry_at: "r" });
    expect(mocks.edge).toHaveBeenCalledWith("aaa.bbb.ccc", { action: "request", phone: "01112345678" });
  });

  it("verifies and invalidates by challenge id only", async () => {
    mocks.edge.mockResolvedValue({ ok: true, status: 200, body: { verified: true } });
    expect(await (await v1.parentCodeVerification.POST(req("POST", { code: "123456" }), { id: ID })).json()).toEqual({ verified: true });
    expect(mocks.edge).toHaveBeenLastCalledWith("aaa.bbb.ccc", { action: "verify", challengeId: ID, code: "123456" });
    expect((await v1.parentCodeVerification.POST(req("POST", { code: "123456" }), { id: "nope" })).status).toBe(400);
    expect((await v1.parentCodeVerification.POST(req("POST", { code: "12a456" }), { id: ID })).status).toBe(400);
    mocks.edge.mockResolvedValue({ ok: true, status: 200, body: { invalidated: true } });
    expect(await (await v1.parentCode.DELETE(req("DELETE"), { id: ID })).json()).toEqual({ invalidated: true });
  });

  it.each([
    ["invalid_code", 422, "INVALID_CODE", { reason: "incorrect" }], ["expired", 422, "INVALID_CODE", { reason: "expired" }],
    ["same_phone", 422, "SAME_PHONE", undefined], ["cooldown", 429, "THROTTLED", undefined], ["delivery_failed", 502, "DELIVERY_FAILED", undefined],
    ["profile_incomplete", 409, "PROFILE_INCOMPLETE", undefined], ["unavailable", 503, "SERVICE_UNAVAILABLE", undefined],
  ])("maps onboarding %s", async (error, status, code, details) => {
    mocks.edge.mockResolvedValue({ ok: false, status: 400, error });
    const response = await v1.parentCodeVerification.POST(req("POST", { code: "123456" }), { id: ID });
    expect(response.status).toBe(status);
    const body = await response.json();
    expect(body.error.code).toBe(code);
    expect(body.error.details).toEqual(details);
  });

  it("accepts only catalog levels", async () => {
    mocks.edge.mockResolvedValue({ ok: true, status: 200, body: { completed: true } });
    expect(await (await v1.level.PUT(req("PUT", { level_id: "secondary-3" }))).json()).toEqual({ level_id: "secondary-3" });
    expect(mocks.edge).toHaveBeenCalledWith("aaa.bbb.ccc", { action: "complete", levelId: "secondary-3" });
    expect((await v1.level.PUT(req("PUT", { level_id: "grade-12" }))).status).toBe(400);
    expect((await v1.level.PUT(req("PUT", { level_id: "secondary-3", user_id: "user-2" }))).status).toBe(400);
  });
});
