import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  staff: false as boolean,
  domain: {
    startSignupVerification: vi.fn(),
    readSignupVerification: vi.fn(),
    completeSignupVerification: vi.fn(),
    startParentVerificationFor: vi.fn(),
    readParentVerificationFor: vi.fn(),
    cancelParentVerificationFor: vi.fn(),
    parentLinkAvailable: vi.fn(() => true),
  },
}));
vi.mock("./server", () => mocks.domain);
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: { rpc: async (name: string) => name === "is_staff_account" ? { data: mocks.staff, error: null } : { data: { allowed: true }, error: null } },
  } : null,
}));

const v1 = await import("./v1");

const ID = "6f1d2c3b-1111-4222-8333-444455556666";
const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const req = (path: string, init: RequestInit) => new Request(`http://learn.edra.localhost:3000${path}`, init);
const bearer = { authorization: "Bearer aaa.bbb.ccc" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  mocks.domain.parentLinkAvailable.mockReturnValue(true);
});

describe("signup verification", () => {
  it("starts a challenge from first and last names and returns the claim once", async () => {
    mocks.domain.startSignupVerification.mockResolvedValue({ ok: true, data: { id: ID, claim: "c".repeat(43), phone: "+201012345678", link: "https://wa.me/1", expiresAt: "e", retryAt: "r" } });
    const response = await v1.signupVerifications.POST(req("/api/v1/student/signup/verifications", json({ phone: "01012345678", first_name: " Mona ", last_name: "Adel" })));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: ID, claim: "c".repeat(43), phone: "+201012345678", link: "https://wa.me/1", expires_at: "e", retry_at: "r" });
    expect(mocks.domain.startSignupVerification).toHaveBeenCalledWith({ phone: "01012345678", fullName: "Mona Adel" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects any credentials on public steps without calling the service", async () => {
    for (const headers of [bearer, { authorization: "Basic eA==" }, { cookie: "edra-auth-v1=x" }]) {
      const response = await v1.signupVerifications.POST(req("/api/v1/student/signup/verifications", json({ phone: "01012345678", first_name: "A", last_name: "B" }, headers)));
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("UNEXPECTED_CREDENTIALS");
    }
    expect(mocks.domain.startSignupVerification).not.toHaveBeenCalled();
  });

  it("maps the code fallback, limits and unknown fields", async () => {
    mocks.domain.startSignupVerification.mockResolvedValueOnce({ ok: false, error: "use_code" });
    let response = await v1.signupVerifications.POST(req("/x", json({ phone: "01012345678", first_name: "A", last_name: "B" })));
    expect([response.status, (await response.json()).error.code]).toEqual([409, "SIGNUP_USE_CODE"]);
    mocks.domain.startSignupVerification.mockResolvedValueOnce({ ok: false, error: "cooldown" });
    response = await v1.signupVerifications.POST(req("/x", json({ phone: "01012345678", first_name: "A", last_name: "B" })));
    expect([response.status, response.headers.get("retry-after")]).toEqual([429, "15"]);
    response = await v1.signupVerifications.POST(req("/x", json({ phone: "01012345678", first_name: "A", last_name: "B", password: "secret" })));
    expect(response.status).toBe(400);
  });

  it("reads status only with the claim in the body", async () => {
    mocks.domain.readSignupVerification.mockResolvedValue({ ok: true, data: "verified" });
    const response = await v1.signupVerificationStatus.POST(req(`/x/${ID}/status`, json({ claim: "k" })), { id: ID });
    expect(await response.json()).toEqual({ status: "verified" });
    expect(mocks.domain.readSignupVerification).toHaveBeenCalledWith({ id: ID, claim: "k" });
  });

  it.each([
    ["pending", 409, "VERIFICATION_PENDING"], ["completed", 409, "SIGNUP_COMPLETED"], ["already_registered", 409, "ALREADY_REGISTERED"],
    ["conflict", 409, "SIGNUP_CONFLICT"], ["weak_password", 422, "WEAK_PASSWORD"], ["expired", 410, "VERIFICATION_ENDED"], ["unavailable", 503, "SERVICE_UNAVAILABLE"],
  ])("maps completion %s", async (error, status, code) => {
    mocks.domain.completeSignupVerification.mockResolvedValue({ ok: false, error });
    const response = await v1.signupVerificationCompletion.POST(req(`/x/${ID}/completion`, json({ claim: "k", password: "password1" })), { id: ID });
    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe(code);
  });

  it("returns no session after completion", async () => {
    mocks.domain.completeSignupVerification.mockResolvedValue({ ok: true, data: { phone: "+201012345678" } });
    const response = await v1.signupVerificationCompletion.POST(req(`/x/${ID}/completion`, json({ claim: "k", password: "password1" })), { id: ID });
    expect(await response.json()).toEqual({ phone: "+201012345678" });
  });
});

describe("parent links", () => {
  it("binds the challenge to the bearer's user, never the body", async () => {
    mocks.domain.startParentVerificationFor.mockResolvedValue({ ok: true, data: { id: ID, phone: "+201112345678", link: "https://wa.me/2", expiresAt: "e", retryAt: "r" } });
    const response = await v1.parentVerifications.POST(req("/x", json({ phone: "01112345678" }, bearer)));
    expect(response.status).toBe(201);
    expect(mocks.domain.startParentVerificationFor).toHaveBeenCalledWith("user-1", "01112345678");
    const smuggled = await v1.parentVerifications.POST(req("/x", json({ phone: "01112345678", user_id: "user-2" }, bearer)));
    expect(smuggled.status).toBe(400);
  });

  it("refuses missing or mixed credentials and staff accounts", async () => {
    expect((await v1.parentVerifications.POST(req("/x", json({ phone: "01112345678" })))).status).toBe(401);
    const mixed = await v1.parentVerifications.POST(req("/x", json({ phone: "01112345678" }, { ...bearer, cookie: "edra-auth-v1=x" })));
    expect((await mixed.json()).error.code).toBe("AMBIGUOUS_AUTHENTICATION");
    mocks.staff = true;
    const staff = await v1.parentVerifications.POST(req("/x", json({ phone: "01112345678" }, bearer)));
    expect([staff.status, (await staff.json()).error.code]).toEqual([403, "STUDENT_ACCOUNT_REQUIRED"]);
    expect(mocks.domain.startParentVerificationFor).not.toHaveBeenCalled();
  });

  it("points to the code fallback when links are off and maps refusals", async () => {
    mocks.domain.parentLinkAvailable.mockReturnValue(false);
    const off = await v1.parentVerifications.POST(req("/x", json({ phone: "01112345678" }, bearer)));
    expect((await off.json()).error.code).toBe("PARENT_LINK_UNAVAILABLE");
    mocks.domain.parentLinkAvailable.mockReturnValue(true);
    for (const [error, code] of [["same_phone", "SAME_PHONE"], ["already_complete", "SETUP_COMPLETE"], ["account_phone_unverified", "ACCOUNT_PHONE_UNVERIFIED"]]) {
      mocks.domain.startParentVerificationFor.mockResolvedValueOnce({ ok: false, error });
      const response = await v1.parentVerifications.POST(req("/x", json({ phone: "01112345678" }, bearer)));
      expect((await response.json()).error.code).toBe(code);
    }
  });

  it("reads and withdraws only the caller's own link", async () => {
    mocks.domain.readParentVerificationFor.mockResolvedValue({ ok: true, data: { status: "verified", id: ID, phone: "+201112345678", expiresAt: "e", retryAt: "r" } });
    const current = await v1.currentParentVerification.GET(req("/x", { headers: bearer }));
    expect(await current.json()).toEqual({ status: "verified", id: ID, phone: "+201112345678", expires_at: "e", retry_at: "r" });
    mocks.domain.cancelParentVerificationFor.mockResolvedValue({ ok: true, data: false });
    const cancel = await v1.parentVerification.DELETE(req("/x", { method: "DELETE", headers: bearer }), { id: ID });
    expect(await cancel.json()).toEqual({ withdrawn: false });
    expect(mocks.domain.cancelParentVerificationFor).toHaveBeenCalledWith("user-1", ID);
  });
});
