import { beforeEach, describe, expect, it, vi } from "vitest";

const { bearerAuthorityMock } = vi.hoisted(() => ({
  bearerAuthorityMock: vi.fn(),
}));

vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: bearerAuthorityMock,
}));

import { AUTH_COOKIE_NAME } from "@/lib/supabase/cookie-policy";
import { withPublicApi, withStaffApi, withStudentApi } from "./handler";

const VALID_JWT = "aaa.bbb.ccc";

function bearerRequest(headers: Record<string, string> = {}) {
  return new Request("https://app.edra.test/api/v1/student/home", {
    headers: { authorization: `Bearer ${VALID_JWT}`, ...headers },
  });
}

describe("withStudentApi parallel checks & security guards", () => {
  beforeEach(() => {
    bearerAuthorityMock.mockReset();
  });

  it("dispatches consume_api_quota and is_staff_account in parallel", async () => {
    let releaseQuota!: (value: { data: { allowed: boolean }; error: null }) => void;
    const called: string[] = [];
    const rpc = vi.fn((fn: string) => {
      called.push(fn);
      if (fn === "consume_api_quota") {
        return new Promise((resolve) => {
          releaseQuota = resolve;
        });
      }
      if (fn === "is_staff_account") {
        return Promise.resolve({ data: false, error: null });
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });
    bearerAuthorityMock.mockResolvedValue({ db: { rpc }, userId: "student-1" });

    const handler = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const pending = withStudentApi(bearerRequest(), "GET, OPTIONS", "read", handler);

    // Flush microtasks so bearerAuthority resolves and starts the RPCs.
    await Promise.resolve();
    await Promise.resolve();

    // Both RPCs must already be in flight before quota resolves.
    expect(called).toEqual(["consume_api_quota", "is_staff_account"]);

    releaseQuota({ data: { allowed: true }, error: null });
    const response = await pending;
    expect(response.status).toBe(200);
    expect(response.headers.get("server-timing")).toMatch(/^auth;dur=\d+\.\d, quota;dur=\d+\.\d, handler;dur=\d+\.\d, total;dur=\d+\.\d$/);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("rejects staff accounts with 403 STUDENT_ACCOUNT_REQUIRED", async () => {
    const rpc = vi.fn(async (fn: string) =>
      fn === "consume_api_quota"
        ? { data: { allowed: true }, error: null }
        : { data: true, error: null },
    );
    bearerAuthorityMock.mockResolvedValue({ db: { rpc }, userId: "staff-1" });

    const handler = vi.fn();
    const response = await withStudentApi(bearerRequest(), "GET, OPTIONS", "read", handler);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "STUDENT_ACCOUNT_REQUIRED" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects revoked sessions with 401 UNAUTHENTICATED even if quota fails open", async () => {
    const rpc = vi.fn(async (fn: string) =>
      fn === "consume_api_quota"
        ? { data: null, error: { code: "57014" } }
        : { data: null, error: { code: "EDRA_SESSION_INACTIVE" } },
    );
    bearerAuthorityMock.mockResolvedValue({ db: { rpc }, userId: "revoked-1" });

    const handler = vi.fn();
    const response = await withStudentApi(bearerRequest(), "GET, OPTIONS", "read", handler);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns 429 THROTTLED when quota is exhausted", async () => {
    const rpc = vi.fn(async (fn: string) =>
      fn === "consume_api_quota"
        ? { data: { allowed: false, retry_after: 42 }, error: null }
        : { data: false, error: null },
    );
    bearerAuthorityMock.mockResolvedValue({ db: { rpc }, userId: "student-1" });

    const handler = vi.fn();
    const response = await withStudentApi(bearerRequest(), "GET, OPTIONS", "write", handler);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects mixed bearer + cookie auth on withStaffApi", async () => {
    const response = await withStaffApi(
      bearerRequest({ cookie: `${AUTH_COOKIE_NAME}=abc` }),
      "GET, OPTIONS",
      "read",
      vi.fn(),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "AMBIGUOUS_AUTHENTICATION" } });
    expect(bearerAuthorityMock).not.toHaveBeenCalled();
  });

  it("rejects credentials on withPublicApi", async () => {
    const response = await withPublicApi(bearerRequest(), "POST, OPTIONS", vi.fn());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "UNEXPECTED_CREDENTIALS" } });
  });
});
