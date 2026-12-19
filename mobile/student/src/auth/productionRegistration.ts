import { apiPath } from "../api/client.ts";
import { read, UUID, type PublicApiClient, type PublicFailure } from "../api/publicClient.ts";
import {
  isWhatsAppLink,
  type CallOptions,
  type CodeError,
  type RecoveryCompleteError,
  type RecoveryCompletion,
  type RecoveryGrant,
  type RegistrationService,
  type ServiceResult,
  type SignupChallenge,
  type SignupCompleteError,
  type SignupReadError,
  type SignupStartError,
  type SignupStatus,
} from "./registration.ts";

/**
 * The subset of a Supabase auth client the code operations use. Only an isolated, non-persisting client
 * (`transientAuth.ts`) is ever passed here, never the app's auth authority.
 */
export type TransientAuth = {
  signUp(credentials: {
    phone: string;
    password: string;
    options: { channel: "sms"; data: { full_name: string } };
  }): Promise<{ error: unknown; data: { session: unknown } | null }>;
  verifyOtp(params: { phone: string; token: string; type: "sms" }): Promise<{ error: unknown; data: { session: unknown } | null }>;
  resend(params: { phone: string; type: "sms" }): Promise<{ error: unknown }>;
  signInWithOtp(params: { phone: string; options: { channel: "sms"; shouldCreateUser: false } }): Promise<{ error: unknown }>;
  signOut(options: { scope: "local" }): Promise<{ error: unknown }>;
};

/** A new isolated client for each operation. */
export type TransientAuthFactory = () => TransientAuth;

export type ProductionRegistrationDependencies = Readonly<{
  api: PublicApiClient;
  transientAuth: TransientAuthFactory;
  newId: () => string;
  now?: () => number;
}>;

const PHONE = /^\+201[0125]\d{8}$/;
const SIGNUP_STATUSES = ["pending", "verified", "expired", "locked", "superseded", "completed", "not_found"] as const;
const ENDED = ["expired", "locked", "superseded", "not_found"] as const;
/** `THROTTLED` with a short `Retry-After` is the per-attempt cooldown; longer is the hourly limit. */
const COOLDOWN_MAX_SECONDS = 60;
/** The ticket is single use and short-lived; a server expiry further out than this is not trusted. */
const TICKET_MAX_MS = 15 * 60 * 1000;

type Ticket = { ticket: string; expiresAt: number; inFlight: boolean };

const fail = <E extends string>(error: E, retryAfter?: number | null) =>
  ({ ok: false, error, ...(retryAfter != null ? { retryAfter } : {}) }) as const;

/** Transport failures that never produced a server decision. */
function transportError(failure: PublicFailure): "network" | "unavailable" {
  return failure.kind === "network" || failure.kind === "cancelled" ? "network" : "unavailable";
}

export function decodeChallenge(json: unknown): SignupChallenge {
  const body = read.object(json);
  const link = read.string(body.link);
  if (!isWhatsAppLink(link)) throw new TypeError("wa.me link expected");
  return {
    id: read.string(body.id, UUID),
    claim: read.string(body.claim, /^[A-Za-z0-9_-]{43}$/),
    phone: read.string(body.phone, PHONE),
    link,
    expiresAt: read.time(body.expires_at),
    retryAt: read.time(body.retry_at),
  };
}

/**
 * The production `RegistrationService` over Edra's public onboarding API
 * (web/docs/api/student-onboarding.md) and, for the code fallback and recovery code requests, an isolated
 * Supabase client per operation. The recovery ticket lives only in this object's memory, keyed by an
 * opaque handle, and is forgotten after use, expiry or cancellation. Nothing here signs anyone in: the
 * flows sign in through the session controller with an ordinary password afterwards.
 */
export class ProductionRegistrationService implements RegistrationService {
  private readonly deps: ProductionRegistrationDependencies;
  private readonly tickets = new Map<string, Ticket>();
  private readonly now: () => number;

  constructor(deps: ProductionRegistrationDependencies) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  async startSignup(
    input: Readonly<{ phone: string; firstName: string; lastName: string }>,
    options?: CallOptions,
  ): Promise<ServiceResult<SignupChallenge, SignupStartError>> {
    const result = await this.deps.api.post(
      "api/v1/student/signup/verifications",
      { phone: input.phone, first_name: input.firstName, last_name: input.lastName },
      // Not retried: a repeated start opens a new challenge that supersedes the first.
      { decode: decodeChallenge, signal: options?.signal, retry: "none" },
    );
    if (result.ok) return result;
    const { failure } = result;
    if (failure.kind !== "rejected") return fail(transportError(failure));
    if (failure.code === "SIGNUP_USE_CODE") return fail("use_code");
    if (failure.status === 429) {
      const seconds = failure.retryAfter;
      return fail(seconds !== null && seconds <= COOLDOWN_MAX_SECONDS ? "cooldown" : "rate_limited", seconds);
    }
    if (failure.code === "INVALID_REQUEST") return fail("invalid_request");
    return fail("unavailable");
  }

  async readSignup(input: Readonly<{ id: string; claim: string }>, options?: CallOptions): Promise<ServiceResult<SignupStatus, SignupReadError>> {
    if (!UUID.test(input.id)) return fail("invalid_request");
    const result = await this.deps.api.post(
      `api/v1/student/signup/verifications/${apiPath(input.id)}/status`,
      { claim: input.claim },
      { decode: (json) => read.oneOf(read.object(json).status, SIGNUP_STATUSES), signal: options?.signal, retry: "idempotent" },
    );
    if (result.ok) return result;
    const { failure } = result;
    if (failure.kind !== "rejected") return fail(transportError(failure));
    return fail(failure.code === "INVALID_REQUEST" ? "invalid_request" : "unavailable");
  }

  async completeSignup(
    input: Readonly<{ id: string; claim: string; password: string }>,
    options?: CallOptions,
  ): Promise<ServiceResult<Readonly<{ phone: string }>, SignupCompleteError>> {
    if (!UUID.test(input.id)) return fail("invalid_request");
    const result = await this.deps.api.post(
      `api/v1/student/signup/verifications/${apiPath(input.id)}/completion`,
      { claim: input.claim, password: input.password },
      // Documented as safe to repeat: a completion that applied answers SIGNUP_COMPLETED.
      { decode: (json) => ({ phone: read.string(read.object(json).phone, PHONE) }), signal: options?.signal, retry: "idempotent" },
    );
    if (result.ok) return result;
    const { failure } = result;
    if (failure.kind !== "rejected") return fail(transportError(failure));
    switch (failure.code) {
      case "VERIFICATION_PENDING":
        return fail("pending");
      case "ALREADY_REGISTERED":
        return fail("already_registered");
      case "SIGNUP_CONFLICT":
        return fail("conflict");
      case "SIGNUP_COMPLETED":
        return fail("completed");
      case "WEAK_PASSWORD":
        return fail("weak_password");
      case "INVALID_REQUEST":
        return fail("invalid_request");
      case "VERIFICATION_ENDED": {
        const status = isEnded(failure.details) ? failure.details.status : "not_found";
        return fail(status);
      }
      default:
        return fail("unavailable");
    }
  }

  async startCodeSignup(input: Readonly<{ phone: string; fullName: string; password: string }>): Promise<ServiceResult<null, CodeError>> {
    const auth = this.deps.transientAuth();
    try {
      const { error, data } = await auth.signUp({
        phone: input.phone,
        password: input.password,
        options: { channel: "sms", data: { full_name: input.fullName } },
      });
      // A project without phone confirmation would return a session: never keep it.
      if (data?.session) await discardSession(auth);
      return error ? fail(codeError(error, "signup")) : { ok: true, value: null };
    } catch (error) {
      return fail(codeError(error, "signup"));
    }
  }

  async resendSignupCode(phone: string): Promise<ServiceResult<null, CodeError>> {
    try {
      const { error } = await this.deps.transientAuth().resend({ phone, type: "sms" });
      return error ? fail(codeError(error, "send")) : { ok: true, value: null };
    } catch (error) {
      return fail(codeError(error, "send"));
    }
  }

  /**
   * Confirms the number on an isolated client. The phone-code session it yields is signed out at once and
   * dropped with the client, even if the flow was cancelled meanwhile; the app then signs in with the
   * password through its own authority.
   */
  async verifySignupCode(input: Readonly<{ phone: string; code: string }>): Promise<ServiceResult<null, CodeError>> {
    const auth = this.deps.transientAuth();
    try {
      const { error, data } = await auth.verifyOtp({ phone: input.phone, token: input.code, type: "sms" });
      if (data?.session) await discardSession(auth);
      return error ? fail(codeError(error, "verify")) : { ok: true, value: null };
    } catch (error) {
      return fail(codeError(error, "verify"));
    }
  }

  /** Unknown numbers answer exactly like known ones. */
  async requestRecoveryCode(phone: string): Promise<ServiceResult<null, CodeError>> {
    try {
      const { error } = await this.deps.transientAuth().signInWithOtp({ phone, options: { channel: "sms", shouldCreateUser: false } });
      if (!error) return { ok: true, value: null };
      const kind = codeErrorOf(error, "recovery");
      return kind === "unknown_account" ? { ok: true, value: null } : fail(kind);
    } catch (error) {
      return fail(codeError(error, "send"));
    }
  }

  async verifyRecoveryCode(input: Readonly<{ phone: string; code: string }>, options?: CallOptions): Promise<ServiceResult<RecoveryGrant, CodeError>> {
    const result = await this.deps.api.post(
      "api/v1/auth/recovery/verification",
      { phone: input.phone, code: input.code },
      {
        decode: (json) => {
          const body = read.object(json);
          return { ticket: read.string(body.recovery_ticket, /^rcv1\.[A-Za-z0-9._~-]+$/), expiresAt: read.time(body.expires_at) };
        },
        signal: options?.signal,
        // The code is consumed on the server: never resend it automatically.
        retry: "none",
      },
    );
    if (!result.ok) {
      const { failure } = result;
      if (failure.kind !== "rejected") return fail(transportError(failure));
      if (failure.code === "INVALID_CODE") return fail("invalid_code");
      if (failure.status === 429) return fail("rate_limited", failure.retryAfter);
      return fail("unavailable");
    }
    const now = this.now();
    const expiresAt = Math.min(Date.parse(result.value.expiresAt), now + TICKET_MAX_MS);
    const handle = this.deps.newId();
    this.tickets.set(handle, { ticket: result.value.ticket, expiresAt, inFlight: false });
    return { ok: true, value: { handle, expiresAt: new Date(expiresAt).toISOString() } };
  }

  async completeRecovery(
    grant: RecoveryGrant,
    password: string,
    options?: CallOptions,
  ): Promise<ServiceResult<RecoveryCompletion, RecoveryCompleteError>> {
    const entry = this.tickets.get(grant.handle);
    if (!entry) return fail("session_expired");
    if (this.now() >= entry.expiresAt) {
      this.tickets.delete(grant.handle);
      return fail("session_expired");
    }
    if (entry.inFlight) return fail("unavailable");
    entry.inFlight = true;
    let result;
    try {
      result = await this.deps.api.post(
        "api/v1/auth/recovery/password",
        { recovery_ticket: entry.ticket, password },
        {
          decode: (json) => {
            const body = read.object(json);
            if (body.password_changed !== true || body.signed_out !== true) throw new TypeError("confirmation expected");
            return null;
          },
          signal: options?.signal,
          // Repeating is safe but ambiguous; the flow decides, with the outcome reported as unknown.
          retry: "none",
        },
      );
    } finally {
      entry.inFlight = false;
    }
    if (result.ok) {
      this.tickets.delete(grant.handle);
      return { ok: true, value: { otherSessionsSignedOut: true } };
    }
    const { failure } = result;
    if (failure.kind !== "rejected") {
      if (failure.kind === "cancelled" && !failure.outcomeUnknown) return fail("network");
      // Sent but unanswered (or an unreadable 2xx): keep the ticket so the same request can be repeated.
      return fail(failure.outcomeUnknown ? "outcome_unknown" : "network");
    }
    if (failure.code === "SIGN_OUT_INCOMPLETE" && passwordChanged(failure.details)) {
      this.tickets.delete(grant.handle);
      return { ok: true, value: { otherSessionsSignedOut: false } };
    }
    if (failure.code === "RECOVERY_EXPIRED") {
      this.tickets.delete(grant.handle);
      return fail("session_expired");
    }
    if (failure.code === "WEAK_PASSWORD") return fail("weak_password");
    // Throttled before the ticket was used: it stays valid for the same request after `Retry-After`.
    if (failure.status === 429) return fail("rate_limited", failure.retryAfter);
    if (failure.status >= 500) {
      // `503 SERVICE_UNAVAILABLE`, `500 INTERNAL` or any other server failure: the password may or may not
      // have changed. The contract treats the ticket as used, so it is never sent again.
      this.tickets.delete(grant.handle);
      return fail("password_maybe_changed");
    }
    return fail("unavailable");
  }

  async discardRecovery(grant: RecoveryGrant): Promise<void> {
    this.tickets.delete(grant.handle);
  }

  /** Test hook: how many tickets are held. */
  get heldTickets(): number {
    return this.tickets.size;
  }
}

function isEnded(details: unknown): details is { status: (typeof ENDED)[number] } {
  return typeof details === "object" && details !== null && (ENDED as readonly unknown[]).includes((details as { status?: unknown }).status);
}

function passwordChanged(details: unknown): boolean {
  return typeof details === "object" && details !== null && (details as { password_changed?: unknown }).password_changed === true;
}

async function discardSession(auth: TransientAuth): Promise<void> {
  try {
    await auth.signOut({ scope: "local" });
  } catch {
    // The client holds it only in memory and is dropped with this call.
  }
}

function codeError(error: unknown, operation: "signup" | "send" | "verify"): CodeError {
  const kind = codeErrorOf(error, operation);
  return kind === "unknown_account" ? "unavailable" : kind;
}

type Fields = { __isAuthError?: unknown; name?: unknown; status?: unknown; code?: unknown };

/**
 * Supabase auth errors for the code operations, by error type, status and code (never message text).
 * `unknown_account` is internal: recovery requests answer it like success.
 */
export function codeErrorOf(error: unknown, operation: "signup" | "send" | "verify" | "recovery"): CodeError | "unknown_account" {
  const e: Fields = typeof error === "object" && error !== null ? (error as Fields) : {};
  const name = e.__isAuthError === true && typeof e.name === "string" ? e.name : null;
  if (name === "AuthRetryableFetchError" || (name === null && e.name === "TypeError")) return "network";
  if (name !== "AuthApiError") return "unavailable";
  const code = typeof e.code === "string" ? e.code : null;
  if (e.status === 429 || code === "over_sms_send_rate_limit" || code === "over_request_rate_limit") return "rate_limited";
  if (code === "sms_send_failed") return "delivery_failed";
  if (operation === "verify" && (code === "otp_expired" || code === "validation_failed")) return "invalid_code";
  if (operation === "signup" && (code === "user_already_exists" || code === "phone_exists")) return "already_registered";
  if (operation === "signup" && code === "weak_password") return "weak_password";
  if (operation === "recovery" && (code === "otp_disabled" || code === "user_not_found" || code === "signup_disabled")) return "unknown_account";
  return "unavailable";
}
