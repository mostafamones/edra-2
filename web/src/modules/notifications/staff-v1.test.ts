import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => {
    if (token !== "staff.token.ok") return null;
    const db = {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        return mocks.rpc(name, args);
      },
    };
    return { userId: "00000000-0000-4000-8000-000000000201", db };
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => { throw new Error("cookie client must not be used"); },
}));

const { accountPushDevices } = await import("./staff-v1");

const AUTH = { authorization: "Bearer staff.token.ok" };
const URL_BASE = "https://edra.test/api/v1/account/push-devices";
const post = (body: unknown, headers: Record<string, string> = AUTH) =>
  new Request(URL_BASE, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("staff push devices v1 API", () => {
  it("requires a bearer token and rejects mixed cookie credentials", async () => {
    expect((await accountPushDevices.POST(post({}, {}))).status).toBe(401);
    const mixed = await accountPushDevices.POST(post({}, { ...AUTH, cookie: "sb-edra-auth-token=x" }));
    expect([400, 401]).toContain(mixed.status);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("registers a staff device for any signed-in account (no student check)", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { id: "11111111-1111-4111-8111-111111111111", platform: "ios", provider: "apns", registeredAt: "2026-12-23T10:00:00Z" },
      error: null,
    });
    const res = await accountPushDevices.POST(post({ platform: "ios", provider: "apns", token: "a".repeat(64), device_id: "install-1234" }));
    expect(res.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith("register_staff_push_device", {
      p_platform: "ios", p_provider: "apns", p_token: "a".repeat(64), p_device_id: "install-1234",
    });
    expect(mocks.rpc).not.toHaveBeenCalledWith("is_staff_account", expect.anything());
    expect(await res.json()).toEqual({
      id: "11111111-1111-4111-8111-111111111111", platform: "ios", provider: "apns", registered_at: "2026-12-23T10:00:00Z",
    });
  });

  it("rejects mismatched platform/provider and extra fields before the database", async () => {
    expect((await accountPushDevices.POST(post({ platform: "ios", provider: "fcm", token: "a".repeat(64), device_id: "install-1234" }))).status).toBe(400);
    expect((await accountPushDevices.POST(post({ platform: "ios", provider: "apns", token: "a".repeat(64), device_id: "install-1234", user_id: "x" }))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("maps database validation and inactive sessions", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "validation", code: "P0001" } });
    expect((await accountPushDevices.POST(post({ platform: "android", provider: "fcm", token: "f".repeat(40), device_id: "install-1234" }))).status).toBe(400);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "not_authenticated", code: "42501" } });
    expect((await accountPushDevices.POST(post({ platform: "android", provider: "fcm", token: "f".repeat(40), device_id: "install-1234" }))).status).toBe(401);
  });

  it("unregisters by device id and rejects repeated query keys", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const res = await accountPushDevices.DELETE(new Request(`${URL_BASE}?device_id=install-1234`, { method: "DELETE", headers: AUTH }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ removed: true });
    expect(mocks.rpc).toHaveBeenCalledWith("unregister_staff_push_device", { p_device_id: "install-1234" });

    const dup = await accountPushDevices.DELETE(new Request(`${URL_BASE}?device_id=install-1234&device_id=install-5678`, { method: "DELETE", headers: AUTH }));
    expect(dup.status).toBe(400);
  });
});
