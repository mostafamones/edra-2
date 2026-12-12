import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ authority: vi.fn() }));
vi.mock("@/lib/supabase/authority", () => ({ cookieAuthority: mocks.authority }));
vi.mock("@/lib/server/request", () => ({ getRequest: () => { throw new Error("no request"); } }));
vi.mock("@/lib/env/public", () => ({ publicEnv: { supabaseUrl: "https://example.supabase.co" } }));

const { cancelParentVerification, completeSignupVerification, consumeInboundVerifications, parentLinkAvailable, readSignupVerification, signupMode, startParentVerification, startSignupVerification } = await import("./server");
const { hashSecret, parseChallengeToken } = await import("./challenge");

const inbound = { phoneNumberId: "555", number: "201000000000" };
const db = (data: unknown = null, error: unknown = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) });
type Db = Parameters<typeof readSignupVerification>[1];
const asDb = (value: ReturnType<typeof db>) => value as unknown as NonNullable<Db>;
const started = { status: "started", id: "6f1d2c3b-1111-4222-8333-444455556666", phone: "+201012345678", expiresAt: "2026-12-12T10:10:00Z", retryAt: "2026-12-12T10:00:30Z" };

const payload = (body: string, phoneNumberId = "555", from = "201012345678") => ({ entry: [{ changes: [{ field: "messages", value: {
  metadata: { phone_number_id: phoneNumberId }, messages: [{ id: "wamid.1", from, timestamp: "1765540800", type: "text", text: { body } }],
} }] }] });

beforeEach(() => { vi.clearAllMocks(); mocks.authority.mockResolvedValue({ userId: "user-1" }); });

const signupDeps = (service: ReturnType<typeof db>, overrides: Partial<{ mode: "inbound" | "code" | "unavailable" }> = {}) =>
  ({ db: asDb(service), mode: overrides.mode ?? "inbound" as const, inbound, requester: () => hashSecret("requester:203.0.113.9") });
const authDb = (rpc: (name: string) => unknown, write: { error: unknown } = { error: null }) => {
  const admin = { createUser: vi.fn().mockResolvedValue({ data: {}, ...write }), updateUserById: vi.fn().mockResolvedValue({ data: {}, ...write }) };
  const service = { rpc: vi.fn(async (name: string) => ({ data: rpc(name), error: null })), auth: { admin } };
  return { service, admin, client: service as unknown as NonNullable<Db> };
};
const claim = "c".repeat(43);

describe("signupMode", () => {
  it("is inbound when the verification number is configured, unless code is forced", () => {
    expect(signupMode({}, inbound)).toBe("inbound");
    expect(signupMode({}, null)).toBe("code");
    expect(signupMode({ WHATSAPP_SIGNUP_VERIFICATION: "code" }, inbound)).toBe("code");
    expect(signupMode({ WHATSAPP_SIGNUP_VERIFICATION: "inbound" }, null)).toBe("unavailable");
    expect(parentLinkAvailable({}, inbound)).toBe(true);
    expect(parentLinkAvailable({}, null)).toBe(false);
    expect(parentLinkAvailable({ WHATSAPP_SIGNUP_VERIFICATION: "code" }, inbound)).toBe(false);
  });
});

describe("startSignupVerification", () => {
  it("creates no account, stores only hashes and binds a fresh claim to this attempt", async () => {
    const service = db(started);
    const result = await startSignupVerification({ phone: "01012345678", fullName: "Mona Adel" }, signupDeps(service));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const link = new URL(result.data.link);
    expect(link.origin + link.pathname).toBe("https://wa.me/201000000000");
    const token = parseChallengeToken(link.searchParams.get("text")!);
    expect(token?.purpose).toBe("account_signup");
    expect(service.rpc).toHaveBeenCalledTimes(1);
    const [name, args] = service.rpc.mock.calls[0];
    expect(name).toBe("start_signup_whatsapp_verification");
    expect(args).toEqual({ p_phone: "+201012345678", p_full_name: "Mona Adel", p_token_hash: hashSecret(token!.token), p_claim_hash: hashSecret(result.data.claim), p_requester_hash: hashSecret("requester:203.0.113.9") });
    expect(JSON.stringify(args)).not.toContain(token!.token);
    expect(JSON.stringify(args)).not.toContain(result.data.claim);
    const again = await startSignupVerification({ phone: "01012345678", fullName: "Mona Adel" }, signupDeps(db(started)));
    expect(again.ok && again.data.claim).not.toBe(result.data.claim);
  });

  it("falls back to the code signup only when configured, and reports limits", async () => {
    const service = db(started);
    expect(await startSignupVerification({ phone: "01012345678", fullName: "A" }, signupDeps(service, { mode: "code" }))).toEqual({ ok: false, error: "use_code" });
    expect(await startSignupVerification({ phone: "01012345678", fullName: "A" }, signupDeps(service, { mode: "unavailable" }))).toEqual({ ok: false, error: "unavailable" });
    expect(service.rpc).not.toHaveBeenCalled();
    expect(await startSignupVerification({ phone: "123", fullName: "A" }, signupDeps(service))).toEqual({ ok: false, error: "invalid_request" });
    expect(await startSignupVerification({ phone: "01012345678", fullName: " " }, signupDeps(service))).toEqual({ ok: false, error: "invalid_request" });
    expect(await startSignupVerification({ phone: "01012345678", fullName: "A" }, signupDeps(db({ status: "rate_limited" })))).toEqual({ ok: false, error: "rate_limited" });
  });

  it("reads status only with a well-formed claim", async () => {
    expect(await readSignupVerification({ id: started.id, claim: "short" }, asDb(db()))).toEqual({ ok: false, error: "invalid_request" });
    const service = db({ status: "verified", expiresAt: started.expiresAt });
    expect(await readSignupVerification({ id: started.id, claim }, asDb(service))).toEqual({ ok: true, data: "verified" });
    expect(service.rpc).toHaveBeenCalledWith("signup_whatsapp_verification_status", { p_id: started.id, p_claim_hash: hashSecret(claim) });
  });
});

describe("completeSignupVerification", () => {
  const input = { id: started.id, claim, password: "chosen-password" };

  it("creates the account for the claimed phone with the claim holder's password", async () => {
    const { client, service, admin } = authDb(() => ({ status: "create", phone: "+201012345678", fullName: "Mona Adel" }));
    expect(await completeSignupVerification({ ...input, phone: "+201099999999" }, client)).toEqual({ ok: true, data: { phone: "+201012345678" } });
    expect(service.rpc).toHaveBeenCalledWith("claim_signup_whatsapp_verification", { p_id: started.id, p_claim_hash: hashSecret(claim) });
    expect(JSON.stringify(service.rpc.mock.calls)).not.toContain("chosen-password");
    expect(admin.createUser).toHaveBeenCalledWith({ phone: "+201012345678", password: "chosen-password", phone_confirm: true, user_metadata: { full_name: "Mona Adel" } });
    expect(admin.updateUserById).not.toHaveBeenCalled();
  });

  it("takes over only the unconfirmed account the database names", async () => {
    const userId = "7a111111-1111-4111-8111-111111111111";
    const { client, admin } = authDb(() => ({ status: "replace", userId, phone: "+201012345678", fullName: "Mona Adel" }));
    expect((await completeSignupVerification(input, client)).ok).toBe(true);
    expect(admin.updateUserById).toHaveBeenCalledWith(userId, { password: "chosen-password", phone_confirm: true, user_metadata: { full_name: "Mona Adel" } });
    expect(admin.createUser).not.toHaveBeenCalled();
  });

  it.each(["already_registered", "conflict", "completed", "superseded", "pending", "expired", "not_found"])("refuses %s without touching Auth", async status => {
    const { client, admin } = authDb(() => ({ status }));
    expect(await completeSignupVerification(input, client)).toEqual({ ok: false, error: status });
    expect(admin.createUser).not.toHaveBeenCalled();
    expect(admin.updateUserById).not.toHaveBeenCalled();
  });

  it("rejects weak passwords and malformed claims before claiming", async () => {
    const { client, service } = authDb(() => ({ status: "create", phone: "+201012345678", fullName: "A" }));
    expect(await completeSignupVerification({ ...input, password: "short" }, client)).toEqual({ ok: false, error: "weak_password" });
    expect(await completeSignupVerification({ ...input, claim: "x" }, client)).toEqual({ ok: false, error: "invalid_request" });
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it("releases the claim when the Auth write fails", async () => {
    const { client, service } = authDb(() => ({ status: "create", phone: "+201012345678", fullName: "A" }), { error: { message: "Database error creating new user" } });
    expect(await completeSignupVerification(input, client)).toEqual({ ok: false, error: "unavailable" });
    expect(service.rpc).toHaveBeenLastCalledWith("release_signup_whatsapp_verification", { p_id: started.id, p_claim_hash: hashSecret(claim) });
  });
});

describe("parent verification", () => {
  it("requires a signed-in caller and binds the challenge to that user", async () => {
    mocks.authority.mockResolvedValueOnce(null);
    expect(await startParentVerification("01012345678", { db: asDb(db(started)), inbound })).toEqual({ ok: false, error: "not_authenticated" });
    const service = db(started);
    const result = await startParentVerification("01012345678", { db: asDb(service), inbound });
    expect(result.ok && parseChallengeToken(new URL(result.data.link).searchParams.get("text")!)?.purpose).toBe("parent_phone");
    expect(service.rpc.mock.calls[0][1]).toMatchObject({ p_user_id: "user-1", p_phone: "+201012345678" });
  });

  it("cancels only the caller's link", async () => {
    const service = db(true);
    expect(await cancelParentVerification(started.id, asDb(service))).toEqual({ ok: true, data: true });
    expect(service.rpc).toHaveBeenCalledWith("cancel_parent_whatsapp_verification", { p_user_id: "user-1", p_id: started.id });
    expect(await cancelParentVerification("x", asDb(service))).toEqual({ ok: false, error: "invalid_request" });
  });
});

describe("consumeInboundVerifications", () => {
  const token = "EDRA-P-ABCDEFGHJKLM";

  it("consumes a challenge sent to Edra's verification number with the exact sender", async () => {
    const service = db({ outcome: "verified" });
    expect(await consumeInboundVerifications(payload(`I am the parent: ${token}`), { db: asDb(service), inbound })).toBe(true);
    expect(service.rpc).toHaveBeenCalledWith("consume_whatsapp_verification", {
      p_message_id: "wamid.1", p_sender: "201012345678", p_purpose: "parent_phone", p_token_hash: hashSecret(token), p_sent_at: "2025-12-12T12:00:00.000Z",
    });
  });

  it("routes signup tokens to the signup purpose", async () => {
    const service = db({ outcome: "verified" });
    const signup = "EDRA-A-ABCDEFGHJKLM";
    expect(await consumeInboundVerifications(payload(`Create my Edra account with this number: ${signup}`), { db: asDb(service), inbound })).toBe(true);
    expect(service.rpc.mock.calls[0][1]).toMatchObject({ p_purpose: "account_signup", p_token_hash: hashSecret(signup), p_sender: "201012345678" });
  });

  it("ignores other business numbers, messages without a challenge and unconfigured inbound", async () => {
    const service = db({ outcome: "verified" });
    expect(await consumeInboundVerifications(payload(token, "999"), { db: asDb(service), inbound })).toBe(true);
    expect(await consumeInboundVerifications(payload("hello"), { db: asDb(service), inbound })).toBe(true);
    expect(await consumeInboundVerifications(payload(token), { db: asDb(service), inbound: null })).toBe(true);
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it("asks for redelivery when the write fails", async () => {
    expect(await consumeInboundVerifications(payload(token), { db: asDb(db(null, { message: "down" })), inbound })).toBe(false);
    expect(await consumeInboundVerifications(payload(token), { db: null, inbound })).toBe(false);
  });
});
