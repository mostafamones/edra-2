import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), staff: false as boolean }));
vi.mock("@/lib/supabase/authority", () => ({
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

const { ids } = await import("./v1");

const academy = (id: string, name: string) => ({ id, name, slug: name.toLowerCase(), icon: "school", bannerArtwork: "chemistry/flask", bannerColor: "#0a0b0c" });
const record = { fullName: "منى عادل", levelName: "Second Secondary", trackName: "Science", groupName: "B", participationType: "in_person" };
const A = "8f1d2c3b-1111-4222-8333-444455556666", B = "9f1d2c3b-1111-4222-8333-444455556666", C = "af1d2c3b-1111-4222-8333-444455556666";
const get = (headers: Record<string, string> = { authorization: "Bearer aaa.bbb.ccc" }, query = "") =>
  ids.GET(new Request(`https://edra.test/api/v1/student/ids${query}`, { headers }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  mocks.rpc.mockResolvedValue({ data: [
    { academy: academy(A, "Nile"), startYear: 2026, access: "active", record, studentCode: "S-104" },
    { academy: academy(B, "Delta"), startYear: 2026, access: "suspended", record: { ...record, participationType: "online_only" }, studentCode: null },
    { academy: academy(C, "Gone"), startYear: 2026, access: "no_current_year", record: null, studentCode: null },
  ], error: null });
});

describe("GET /api/v1/student/ids", () => {
  it("returns one ID per academy with a current record, with the bare code as the QR payload", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ ids: [
      {
        academy: { id: A, name: "Nile", slug: "nile", icon: "school", banner_artwork: "chemistry/flask", banner_color: "#0a0b0c" },
        start_year: 2026, access: "active", record: { full_name: "منى عادل", level_name: "Second Secondary" },
        details: { track_name: "Science", group_name: "B", participation_type: "in_person" },
        student_code: "S-104", qr_payload: "S-104",
      },
      {
        academy: { id: B, name: "Delta", slug: "delta", icon: "school", banner_artwork: "chemistry/flask", banner_color: "#0a0b0c" },
        start_year: 2026, access: "suspended", record: { full_name: "منى عادل", level_name: "Second Secondary" },
        details: { track_name: "Science", group_name: "B", participation_type: "online_only" },
        student_code: null, qr_payload: null,
      },
    ] });
    expect(mocks.rpc.mock.calls).toEqual([["list_my_student_cards", undefined]]);
  });

  it("derives the account from the session only and ignores identifiers in the request", async () => {
    await get(undefined, `?academy_id=${C}&user_id=someone`);
    expect(mocks.rpc.mock.calls).toEqual([["list_my_student_cards", undefined]]);
  });

  it("refuses missing, mixed and staff credentials before reading", async () => {
    expect((await get({})).status).toBe(401);
    expect((await (await get({ authorization: "Bearer aaa.bbb.ccc", cookie: "edra-auth-v1=x" })).json()).error.code).toBe("AMBIGUOUS_AUTHENTICATION");
    mocks.staff = true;
    expect((await (await get()).json()).error.code).toBe("STUDENT_ACCOUNT_REQUIRED");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("answers 503 on a failed or malformed read", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await get()).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: [{ academy: {} }], error: null });
    expect((await get()).status).toBe(503);
  });
});
