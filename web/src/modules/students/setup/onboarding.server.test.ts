import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ publicEnv: { supabaseUrl: "https://example.supabase.co", supabasePublishableKey: "pk" } }));

const { callStudentOnboarding } = await import("./onboarding.server");

describe("callStudentOnboarding", () => {
  it("calls the function as the caller, without browser origin or cookies", async () => {
    const fetcher = vi.fn(async () => Response.json({ verified: true }));
    const result = await callStudentOnboarding("aaa.bbb.ccc", { action: "verify", challengeId: "id", code: "123456" }, fetcher as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, status: 200, body: { verified: true } });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.supabase.co/functions/v1/student-onboarding");
    expect(init.headers).toEqual({ Authorization: "Bearer aaa.bbb.ccc", apikey: "pk", "Content-Type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({ action: "verify", challengeId: "id", code: "123456" });
  });

  it("returns the function's error code, or unavailable when unreachable", async () => {
    const refused = vi.fn(async () => Response.json({ error: "same_phone" }, { status: 400 }));
    expect(await callStudentOnboarding("t", { action: "request", phone: "x" }, refused as unknown as typeof fetch)).toEqual({ ok: false, status: 400, error: "same_phone" });
    const down = vi.fn(async () => { throw new Error("network"); });
    expect(await callStudentOnboarding("t", { action: "status" }, down as unknown as typeof fetch)).toEqual({ ok: false, status: 503, error: "unavailable" });
  });
});
