import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  authority: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/authority", () => ({ cookieAuthority: mocks.authority }));
vi.mock("@/lib/routing", () => ({
  ROUTE_HEADER: "x-edra-platform",
  platformOrigin: (p: string) => p === "student" ? "http://learn.edra.localhost:3000" : "http://app.edra.localhost:3000",
}));

import { heartbeatPost } from "./handler.server";

function req(headers: Record<string, string>, body: unknown) {
  return new Request("http://app.edra.localhost:3000/api/presence/heartbeat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({ error: null });
  mocks.authority.mockResolvedValue({ userId: "u1", db: { rpc: mocks.rpc } });
});

describe("presence heartbeat handler", () => {
  it("rejects wrong origin, cross-site requests, and mismatched surfaces", async () => {
    expect((await heartbeatPost(req({ "x-edra-platform": "staff", origin: "https://evil.test" }, { surface: "staff" }))).status).toBe(403);
    expect((await heartbeatPost(req({ "x-edra-platform": "staff", origin: "http://app.edra.localhost:3000", "sec-fetch-site": "cross-site" }, { surface: "staff" }))).status).toBe(403);
    expect((await heartbeatPost(req({ "x-edra-platform": "staff", origin: "http://app.edra.localhost:3000" }, { surface: "student" }))).status).toBe(400);
  });

  it("returns 401 when unauthenticated and 204 when recorded", async () => {
    mocks.authority.mockResolvedValueOnce(null);
    expect((await heartbeatPost(req({ "x-edra-platform": "staff", origin: "http://app.edra.localhost:3000" }, { surface: "staff" }))).status).toBe(401);

    const academyId = "11111111-1111-4111-8111-111111111111";
    const res = await heartbeatPost(req({ "x-edra-platform": "staff", origin: "http://app.edra.localhost:3000" }, { surface: "staff", academyId }));
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("record_web_presence", { p_surface: "staff", p_academy_id: academyId });
  });
});
