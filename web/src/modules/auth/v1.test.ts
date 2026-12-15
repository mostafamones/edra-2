import { AuthApiError, AuthRetryableFetchError, AuthWeakPasswordError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ publicEnv: { supabaseUrl: "https://example.supabase.co", supabasePublishableKey: "pk" } }));
const mocks = vi.hoisted(() => ({ verify: vi.fn(), complete: vi.fn(), discard: vi.fn() }));
vi.mock("./recovery", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./recovery")>()),
  verifyRecoveryCode: mocks.verify, completePasswordRecovery: mocks.complete, discardRecoverySession: mocks.discard,
}));

vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-secret");
const { classifyAuthError } = await import("./recovery");
const { openRecoveryTicket, sealRecoveryTicket } = await import("./recovery-ticket");
const { requesterAddress } = await import("./recovery-store");
const { recoveryPasswordHandlers, recoveryVerificationHandlers } = await import("./v1");
const { bearerToken } = await import("@/lib/api/handler");

const tokens = { accessToken: "recovery.access.jwt", refreshToken: "refresh-1" };
const post = (body: unknown, headers: Record<string, string> = {}) => new Request("http://learn.edra.localhost:3000/api/v1/auth/recovery/x", {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
});

/** In-memory model of the database ticket ledger and attempt limits (migration 20261226120000). */
function memoryStore(options: { throttle?: number; fail?: boolean } = {}) {
  const tickets = new Map<string, { claim: string | null; spent: boolean }>();
  const store = {
    attempts: [] as Array<[string, string]>,
    tickets,
    beginVerification: vi.fn(async (requester: string, phone: string) => {
      if (options.fail) return null;
      if (options.throttle) return { allowed: false as const, retryAfter: options.throttle };
      store.attempts.push([requester, phone]);
      return { allowed: true as const };
    }),
    issue: vi.fn(async (id: string) => {
      if (options.fail) return false;
      tickets.set(id, { claim: null, spent: false });
      return true;
    }),
    claim: vi.fn(async (id: string, claimId: string) => {
      if (options.fail) return "error" as const;
      const ticket = tickets.get(id);
      if (!ticket || ticket.claim || ticket.spent) return "unavailable" as const;
      ticket.claim = claimId;
      return "claimed" as const;
    }),
    release: vi.fn(async (id: string, claimId: string) => {
      const ticket = tickets.get(id);
      if (!ticket || ticket.claim !== claimId || ticket.spent) return false;
      ticket.claim = null;
      return true;
    }),
    spend: vi.fn(async (id: string, claimId: string) => {
      const ticket = tickets.get(id);
      if (!ticket || ticket.claim !== claimId) return false;
      ticket.spent = true;
      return true;
    }),
  };
  return store;
}

async function issuedTicket(store: ReturnType<typeof memoryStore>) {
  const sealed = (await sealRecoveryTicket(tokens))!;
  await store.issue(sealed.id);
  return sealed.ticket;
}

const code = async (response: Response) => [response.status, (await response.json()).error?.code];
const updateFailure = (failure: string) => ({ ok: false, stage: "update", message: "x", failure, passwordUpdated: false });

beforeEach(() => vi.clearAllMocks());

describe("recovery tickets", () => {
  it("round-trips the sealed session and id without exposing them", async () => {
    const sealed = (await sealRecoveryTicket(tokens, 1_000))!;
    expect(sealed.ticket).toMatch(/^rcv1\.[A-Za-z0-9_-]+$/);
    expect(sealed.ticket).not.toContain("refresh-1");
    expect(sealed.ticket).not.toContain(sealed.id);
    expect(Buffer.from(sealed.ticket.slice(5), "base64url").toString("latin1")).not.toContain("recovery.access");
    expect(sealed.expiresAt).toBe(new Date(601_000).toISOString());
    expect(await openRecoveryTicket(sealed.ticket, 2_000)).toEqual({ id: sealed.id, tokens });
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

describe("typed Auth errors", () => {
  it("classifies by code, status and class, not message", () => {
    expect(classifyAuthError(new AuthWeakPasswordError("anything", 422, ["length"]))).toBe("weak_password");
    expect(classifyAuthError(new AuthApiError("anything", 422, "weak_password"))).toBe("weak_password");
    expect(classifyAuthError(new AuthApiError("New password should be different", 422, "same_password"))).toBe("same_password");
    expect(classifyAuthError(new AuthApiError("password", 429, "over_request_rate_limit"))).toBe("throttled");
    expect(classifyAuthError(new AuthApiError("x", 429, undefined))).toBe("throttled");
    expect(classifyAuthError(new AuthRetryableFetchError("fetch failed", 0))).toBe("unavailable");
    expect(classifyAuthError(new AuthApiError("weak password", 500, "unexpected_failure"))).toBe("unavailable");
    expect(classifyAuthError(new AuthApiError("Token has expired or is invalid", 403, "otp_expired"))).toBe("invalid_code");
    expect(classifyAuthError(new AuthApiError("x", 403, "session_not_found"))).toBe("session");
    // A message mentioning "password" is not a password rejection.
    expect(classifyAuthError(new AuthApiError("password column", 400, "validation_failed"))).toBe("rejected");
    expect(classifyAuthError(new Error("rate limit"))).toBe("unavailable");
  });
});

describe("POST /api/v1/auth/recovery/verification", () => {
  it("records an attempt, issues a ticket and never returns Supabase tokens", async () => {
    const store = memoryStore();
    mocks.verify.mockResolvedValue({ ok: true, tokens, userId: "u1" });
    const request = post({ phone: "01012345678", code: "123456" }, { "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.1" });
    const response = await recoveryVerificationHandlers({ store: () => store }).POST(request);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["expires_at", "recovery_ticket"]);
    expect(JSON.stringify(body)).not.toMatch(/refresh-1|recovery\.access/);
    expect(mocks.verify).toHaveBeenCalledWith({ phone: "+201012345678", code: "123456" });
    expect(store.attempts).toEqual([["198.51.100.7", "+201012345678"]]);
    const opened = await openRecoveryTicket(body.recovery_ticket);
    expect(store.issue).toHaveBeenCalledWith(opened!.id, "u1", body.expires_at);
  });

  it("uses only the edge address for the requester", () => {
    expect(requesterAddress(post({}, { "x-forwarded-for": "203.0.113.1" }))).toBe("unknown");
    expect(requesterAddress(post({}, { "cf-connecting-ip": " 198.51.100.7 " }))).toBe("198.51.100.7");
  });

  it("throttles before calling Supabase and fails closed without the store", async () => {
    const limited = memoryStore({ throttle: 420 });
    const response = await recoveryVerificationHandlers({ store: () => limited }).POST(post({ phone: "01012345678", code: "123456" }));
    expect(await code(response)).toEqual([429, "THROTTLED"]);
    expect(response.headers.get("Retry-After")).toBe("420");
    expect(await code(await recoveryVerificationHandlers({ store: () => memoryStore({ fail: true }) }).POST(post({ phone: "01012345678", code: "123456" })))).toEqual([503, "SERVICE_UNAVAILABLE"]);
    expect(await code(await recoveryVerificationHandlers({ store: () => null }).POST(post({ phone: "01012345678", code: "123456" })))).toEqual([503, "SERVICE_UNAVAILABLE"]);
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it("maps typed verification failures", async () => {
    const handlers = recoveryVerificationHandlers({ store: () => memoryStore() });
    const send = () => handlers.POST(post({ phone: "01012345678", code: "000000" }));
    mocks.verify.mockResolvedValue({ ok: false, message: "Too many requests", failure: "invalid_code" });
    expect(await code(await send())).toEqual([422, "INVALID_CODE"]);
    mocks.verify.mockResolvedValue({ ok: false, message: "x", failure: "throttled" });
    expect(await code(await send())).toEqual([429, "THROTTLED"]);
    mocks.verify.mockResolvedValue({ ok: false, message: "x", failure: "unavailable" });
    expect(await code(await send())).toEqual([503, "SERVICE_UNAVAILABLE"]);
  });

  it("discards the recovery session when the ticket cannot be recorded", async () => {
    const store = memoryStore();
    store.issue.mockResolvedValue(false);
    mocks.verify.mockResolvedValue({ ok: true, tokens, userId: "u1" });
    expect(await code(await recoveryVerificationHandlers({ store: () => store }).POST(post({ phone: "01012345678", code: "123456" })))).toEqual([503, "SERVICE_UNAVAILABLE"]);
    expect(mocks.discard).toHaveBeenCalledWith(tokens);
  });

  it("rejects bad input and any credentials", async () => {
    const handlers = recoveryVerificationHandlers({ store: () => memoryStore() });
    expect((await handlers.POST(post({ phone: "01012345678", code: "12" }))).status).toBe(400);
    const signedIn = await handlers.POST(post({ phone: "01012345678", code: "123456" }, { authorization: "Bearer aaa.bbb.ccc" }));
    expect((await signedIn.json()).error.code).toBe("UNEXPECTED_CREDENTIALS");
    expect(mocks.verify).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/auth/recovery/password", () => {
  it("changes the password once and spends the ticket", async () => {
    const store = memoryStore();
    const handlers = recoveryPasswordHandlers({ store: () => store });
    mocks.complete.mockResolvedValue({ ok: true });
    const ticket = await issuedTicket(store);
    const response = await handlers.POST(post({ recovery_ticket: ticket, password: "new-password" }));
    expect(await response.json()).toEqual({ password_changed: true, signed_out: true });
    expect(mocks.complete).toHaveBeenCalledWith("new-password", tokens);
    expect(await code(await handlers.POST(post({ recovery_ticket: ticket, password: "new-password" })))).toEqual([401, "RECOVERY_EXPIRED"]);
    expect(mocks.complete).toHaveBeenCalledTimes(1);
  });

  it("spends the ticket when global sign-out fails, so it cannot be replayed", async () => {
    const store = memoryStore();
    const handlers = recoveryPasswordHandlers({ store: () => store });
    mocks.complete.mockResolvedValue({ ok: false, stage: "signout", message: "x", passwordUpdated: true });
    const ticket = await issuedTicket(store);
    const response = await handlers.POST(post({ recovery_ticket: ticket, password: "new-password" }));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatchObject({ code: "SIGN_OUT_INCOMPLETE", details: { password_changed: true } });
    // The sealed Supabase session may still be alive, but the ledger refuses the replay.
    expect(await code(await handlers.POST(post({ recovery_ticket: ticket, password: "other-password" })))).toEqual([401, "RECOVERY_EXPIRED"]);
    expect(mocks.complete).toHaveBeenCalledTimes(1);
  });

  it("lets only one of two concurrent requests change the password", async () => {
    const store = memoryStore();
    const handlers = recoveryPasswordHandlers({ store: () => store });
    let finish: (value: unknown) => void = () => undefined;
    mocks.complete.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const ticket = await issuedTicket(store);
    const first = handlers.POST(post({ recovery_ticket: ticket, password: "first-password" }));
    await vi.waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
    const second = await handlers.POST(post({ recovery_ticket: ticket, password: "second-password" }));
    expect(await code(second)).toEqual([401, "RECOVERY_EXPIRED"]);
    finish({ ok: true });
    expect((await first).status).toBe(200);
    expect(mocks.complete).toHaveBeenCalledTimes(1);
  });

  it("keeps the ticket after weak, reused or throttled passwords", async () => {
    const store = memoryStore();
    const handlers = recoveryPasswordHandlers({ store: () => store });
    const ticket = await issuedTicket(store);
    const send = () => handlers.POST(post({ recovery_ticket: ticket, password: "new-password" }));
    expect(await code(await handlers.POST(post({ recovery_ticket: ticket, password: "short" })))).toEqual([422, "WEAK_PASSWORD"]);
    expect(store.claim).not.toHaveBeenCalled();
    mocks.complete.mockResolvedValueOnce(updateFailure("weak_password"));
    expect(await code(await send())).toEqual([422, "WEAK_PASSWORD"]);
    mocks.complete.mockResolvedValueOnce(updateFailure("same_password"));
    expect(await code(await send())).toEqual([422, "WEAK_PASSWORD"]);
    mocks.complete.mockResolvedValueOnce(updateFailure("throttled"));
    expect(await code(await send())).toEqual([429, "THROTTLED"]);
    mocks.complete.mockResolvedValueOnce({ ok: false, stage: "session", message: "x", failure: "unavailable", passwordUpdated: false });
    expect(await code(await send())).toEqual([503, "SERVICE_UNAVAILABLE"]);
    mocks.complete.mockResolvedValueOnce({ ok: true });
    expect((await send()).status).toBe(200);
  });

  it("spends the ticket when the outcome is unknown or the session is gone", async () => {
    for (const [result, expected] of [
      [updateFailure("unavailable"), [503, "SERVICE_UNAVAILABLE"]],
      [updateFailure("rejected"), [503, "SERVICE_UNAVAILABLE"]],
      [updateFailure("session"), [401, "RECOVERY_EXPIRED"]],
      [{ ok: false, stage: "session", message: "x", failure: "session", passwordUpdated: false }, [401, "RECOVERY_EXPIRED"]],
    ] as const) {
      const store = memoryStore();
      const handlers = recoveryPasswordHandlers({ store: () => store });
      const ticket = await issuedTicket(store);
      mocks.complete.mockResolvedValueOnce(result);
      expect(await code(await handlers.POST(post({ recovery_ticket: ticket, password: "new-password" })))).toEqual(expected);
      expect(await code(await handlers.POST(post({ recovery_ticket: ticket, password: "new-password" })))).toEqual([401, "RECOVERY_EXPIRED"]);
    }
  });

  it("leaves the claim held when the password call throws", async () => {
    const store = memoryStore();
    const handlers = recoveryPasswordHandlers({ store: () => store });
    const ticket = await issuedTicket(store);
    mocks.complete.mockRejectedValueOnce(new Error("socket hang up"));
    const failed = await handlers.POST(post({ recovery_ticket: ticket, password: "new-password" }));
    expect(failed.status).toBe(500);
    expect((await failed.json()).error.message).not.toMatch(/Idempotency/);
    expect(await code(await handlers.POST(post({ recovery_ticket: ticket, password: "new-password" })))).toEqual([401, "RECOVERY_EXPIRED"]);
  });

  it("checks expiry and authenticity before the password and refuses unknown tickets", async () => {
    const store = memoryStore();
    const handlers = recoveryPasswordHandlers({ store: () => store });
    const expired = (await sealRecoveryTicket(tokens, Date.now() - 11 * 60_000))!;
    expect(await code(await handlers.POST(post({ recovery_ticket: expired.ticket, password: "short" })))).toEqual([401, "RECOVERY_EXPIRED"]);
    expect(await code(await handlers.POST(post({ recovery_ticket: "rcv1.AAAA", password: "short" })))).toEqual([401, "RECOVERY_EXPIRED"]);
    // Sealed but never issued (or issued by another deployment's ledger).
    const unissued = (await sealRecoveryTicket(tokens))!;
    expect(await code(await handlers.POST(post({ recovery_ticket: unissued.ticket, password: "new-password" })))).toEqual([401, "RECOVERY_EXPIRED"]);
    expect(await code(await recoveryPasswordHandlers({ store: () => memoryStore({ fail: true }) }).POST(post({ recovery_ticket: unissued.ticket, password: "new-password" })))).toEqual([503, "SERVICE_UNAVAILABLE"]);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
});
