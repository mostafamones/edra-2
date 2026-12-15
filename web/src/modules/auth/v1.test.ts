import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ publicEnv: { supabaseUrl: "https://example.supabase.co", supabasePublishableKey: "pk" } }));
const mocks = vi.hoisted(() => ({ verify: vi.fn(), complete: vi.fn() }));
vi.mock("./recovery", () => ({ RECOVERY_WINDOW_SECONDS: 600, verifyRecoveryCode: mocks.verify, completePasswordRecovery: mocks.complete }));

vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-secret");
const { openRecoveryTicket, sealRecoveryTicket } = await import("./recovery-ticket");
const { recoveryPassword, recoveryVerification } = await import("./v1");
const { bearerToken } = await import("@/lib/api/handler");

const tokens = { accessToken: "recovery.access.jwt", refreshToken: "refresh-1" };
const post = (body: unknown, headers: Record<string, string> = {}) => new Request("http://learn.edra.localhost:3000/api/v1/auth/recovery/x", {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
});

beforeEach(() => vi.clearAllMocks());

describe("recovery tickets", () => {
  it("round-trips the sealed session without exposing it", async () => {
    const sealed = (await sealRecoveryTicket(tokens, 1_000))!;
    expect(sealed.ticket).toMatch(/^rcv1\.[A-Za-z0-9_-]+$/);
    expect(sealed.ticket).not.toContain("refresh-1");
    expect(Buffer.from(sealed.ticket.slice(5), "base64url").toString("latin1")).not.toContain("recovery.access");
    expect(sealed.expiresAt).toBe(new Date(601_000).toISOString());
    expect(await openRecoveryTicket(sealed.ticket, 2_000)).toEqual(tokens);
    // Never shaped like a bearer access token.
    expect(bearerToken(`Bearer ${sealed.ticket}`)).toBeNull();
  });

  it("rejects expired, tampered, foreign-key and malformed tickets", async () => {
    const { ticket } = (await sealRecoveryTicket(tokens, 1_000))!;
    expect(await openRecoveryTicket(ticket, 601_000)).toBeNull();
    const bytes = Buffer.from(ticket.slice(5), "base64url");
    bytes[bytes.length - 1] ^= 1;
    expect(await openRecoveryTicket(`rcv1.${bytes.toString("base64url")}`, 2_000)).toBeNull();
    expect(await openRecoveryTicket(ticket, 2_000, { SUPABASE_SERVICE_ROLE_KEY: "other" })).toBeNull();
    expect(await openRecoveryTicket(ticket, 2_000, {})).toBeNull();
    for (const value of ["", "rcv1.", "rcv1.***", "abc", 42, null]) expect(await openRecoveryTicket(value, 2_000)).toBeNull();
    expect(await sealRecoveryTicket(tokens, 1_000, {})).toBeNull();
  });
});

describe("POST /api/v1/auth/recovery/verification", () => {
  it("exchanges a verified code for a ticket and never returns Supabase tokens", async () => {
    mocks.verify.mockResolvedValue({ ok: true, tokens });
    const response = await recoveryVerification.POST(post({ phone: "01012345678", code: "123456" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["expires_at", "recovery_ticket"]);
    expect(JSON.stringify(body)).not.toMatch(/refresh-1|recovery\.access/);
    expect(mocks.verify).toHaveBeenCalledWith({ phone: "+201012345678", code: "123456" });
  });

  it("rejects wrong codes, bad input and any credentials", async () => {
    mocks.verify.mockResolvedValue({ ok: false, message: "Token has expired or is invalid" });
    expect((await (await recoveryVerification.POST(post({ phone: "01012345678", code: "000000" }))).json()).error.code).toBe("INVALID_CODE");
    expect((await recoveryVerification.POST(post({ phone: "01012345678", code: "12" }))).status).toBe(400);
    const signedIn = await recoveryVerification.POST(post({ phone: "01012345678", code: "123456" }, { authorization: "Bearer aaa.bbb.ccc" }));
    expect((await signedIn.json()).error.code).toBe("UNEXPECTED_CREDENTIALS");
    expect(mocks.verify).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/v1/auth/recovery/password", () => {
  it("changes the password with a valid ticket and reports global sign-out", async () => {
    mocks.complete.mockResolvedValue({ ok: true });
    const { ticket } = (await sealRecoveryTicket(tokens))!;
    const response = await recoveryPassword.POST(post({ recovery_ticket: ticket, password: "new-password" }));
    expect(await response.json()).toEqual({ password_changed: true, signed_out: true });
    expect(mocks.complete).toHaveBeenCalledWith("new-password", tokens);
  });

  it("refuses forged tickets, weak passwords and replay after sign-out", async () => {
    expect((await (await recoveryPassword.POST(post({ recovery_ticket: "rcv1.AAAA", password: "new-password" }))).json()).error.code).toBe("RECOVERY_EXPIRED");
    const { ticket } = (await sealRecoveryTicket(tokens))!;
    expect((await (await recoveryPassword.POST(post({ recovery_ticket: ticket, password: "short" }))).json()).error.code).toBe("WEAK_PASSWORD");
    expect(mocks.complete).not.toHaveBeenCalled();
    // The first use signed every session out, so the sealed session no longer restores.
    mocks.complete.mockResolvedValue({ ok: false, stage: "session", message: "Invalid Refresh Token", passwordUpdated: false });
    const replay = await recoveryPassword.POST(post({ recovery_ticket: ticket, password: "new-password" }));
    expect([replay.status, (await replay.json()).error.code]).toEqual([401, "RECOVERY_EXPIRED"]);
  });

  it("reports a changed password whose sign-out failed", async () => {
    mocks.complete.mockResolvedValue({ ok: false, stage: "signout", message: "x", passwordUpdated: true });
    const { ticket } = (await sealRecoveryTicket(tokens))!;
    const response = await recoveryPassword.POST(post({ recovery_ticket: ticket, password: "new-password" }));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatchObject({ code: "SIGN_OUT_INCOMPLETE", details: { password_changed: true } });
  });
});
