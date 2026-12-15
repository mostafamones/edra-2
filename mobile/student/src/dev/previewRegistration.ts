import type {
  CodeError,
  RecoveryCompleteError,
  RecoveryCompletion,
  RecoveryGrant,
  RegistrationService,
  ServiceResult,
  SignupChallenge,
  SignupCompleteError,
  SignupReadError,
  SignupStartError,
  SignupStatus,
} from "../auth/registration.ts";
import { PREVIEW_REGISTRATION } from "./samples.ts";

type Challenge = { value: SignupChallenge; status: SignupStatus; opened: boolean };

const ok = <T>(value: T) => ({ ok: true, value }) as const;
const fail = <E extends string>(error: E) => ({ ok: false, error }) as const;

/**
 * A deterministic, development-only stand-in for the trusted registration service. Outcomes follow
 * `PREVIEW_REGISTRATION`; nothing leaves the device and no account or session is created. Opening a
 * challenge's link (through `open`) stands in for sending the WhatsApp message.
 */
export class PreviewRegistrationService implements RegistrationService {
  private readonly challenges = new Map<string, Challenge>();
  private readonly starts = new Map<string, number>();
  private readonly completions = new Map<string, number>();
  private readonly reads = new Map<string, number>();
  private readonly grants = new Set<string>();
  private sequence = 0;
  private readonly delayMs: number;
  private readonly now: () => number;

  constructor(options: { delayMs?: number; now?: () => number } = {}) {
    this.delayMs = options.delayMs ?? 700;
    this.now = options.now ?? (() => Date.now());
  }

  /** The preview's `openLink`: the message "arrives" for the matching challenge. */
  open = async (url: string): Promise<void> => {
    for (const challenge of this.challenges.values()) if (challenge.value.link === url) challenge.opened = true;
  };

  /** Expires every open challenge (development control). */
  expireAll(): void {
    for (const challenge of this.challenges.values()) if (challenge.status === "pending") challenge.status = "expired";
  }

  async startSignup(input: { phone: string; firstName: string; lastName: string }): Promise<ServiceResult<SignupChallenge, SignupStartError>> {
    await this.wait();
    const scenario = suffix(input.phone);
    if (scenario === "0000") return fail("use_code");
    if (scenario === "1111") return fail("cooldown");
    if (scenario === "2222") return fail("rate_limited");
    if (scenario === "3333") return fail("network");
    const attempt = (this.starts.get(input.phone) ?? 0) + 1;
    this.starts.set(input.phone, attempt);
    // Supersede earlier links for this number, as the service does once one is proven.
    for (const challenge of this.challenges.values()) {
      if (challenge.value.phone === input.phone && challenge.status === "pending") challenge.status = "superseded";
    }
    const id = `preview-${++this.sequence}`;
    const token = `EDRA-A-PREVIEW${String(this.sequence).padStart(5, "0")}`;
    const now = this.now();
    const value: SignupChallenge = {
      id,
      claim: `claim-${id}`,
      phone: input.phone,
      link: `https://wa.me/${PREVIEW_REGISTRATION.whatsappNumber}?text=${encodeURIComponent(token)}`,
      expiresAt: new Date(now + 10 * 60_000).toISOString(),
      retryAt: new Date(now + 15_000).toISOString(),
    };
    this.challenges.set(id, { value, status: "pending", opened: false });
    return ok(value);
  }

  async readSignup(input: { id: string; claim: string }): Promise<ServiceResult<SignupStatus, SignupReadError>> {
    await this.wait();
    const challenge = this.challenges.get(input.id);
    if (!challenge || challenge.value.claim !== input.claim) return ok("not_found");
    const scenario = suffix(challenge.value.phone);
    const reads = (this.reads.get(input.id) ?? 0) + 1;
    this.reads.set(input.id, reads);
    if (scenario === "9999" && reads <= 2) return fail("network");
    if (challenge.status === "pending" && scenario === "5555" && (this.starts.get(challenge.value.phone) ?? 0) === 1) {
      challenge.status = "expired";
    }
    if (challenge.status === "pending" && challenge.opened) {
      challenge.status = scenario === "4444" ? "locked" : "verified";
    }
    return ok(challenge.status);
  }

  async completeSignup(input: { id: string; claim: string; password: string }): Promise<ServiceResult<{ phone: string }, SignupCompleteError>> {
    await this.wait();
    const challenge = this.challenges.get(input.id);
    if (!challenge || challenge.value.claim !== input.claim) return fail("not_found");
    if (challenge.status !== "verified") return fail(challenge.status === "pending" ? "pending" : challenge.status === "completed" ? "completed" : "expired");
    const scenario = suffix(challenge.value.phone);
    if (scenario === "6666") return fail("already_registered");
    if (scenario === "7777") return fail("conflict");
    if (input.password === PREVIEW_REGISTRATION.passwords.weak) return fail("weak_password");
    const attempt = (this.completions.get(input.id) ?? 0) + 1;
    this.completions.set(input.id, attempt);
    if (scenario === "8888" && attempt === 1) return fail("unavailable");
    challenge.status = "completed";
    return ok({ phone: challenge.value.phone });
  }

  async startCodeSignup(input: { phone: string; fullName: string; password: string }): Promise<ServiceResult<null, CodeError>> {
    await this.wait();
    if (input.password === PREVIEW_REGISTRATION.passwords.weak) return fail("weak_password");
    return ok(null);
  }

  async resendSignupCode(_phone: string): Promise<ServiceResult<null, CodeError>> {
    await this.wait();
    return ok(null);
  }

  async verifySignupCode(input: { phone: string; code: string }): Promise<ServiceResult<null, CodeError>> {
    await this.wait();
    return codeOutcome(input.code, null);
  }

  async requestRecoveryCode(phone: string): Promise<ServiceResult<null, CodeError>> {
    await this.wait();
    const scenario = suffix(phone);
    if (scenario === "1111") return fail("delivery_failed");
    if (scenario === "2222") return fail("rate_limited");
    if (scenario === "3333") return fail("network");
    return ok(null);
  }

  async verifyRecoveryCode(input: { phone: string; code: string }): Promise<ServiceResult<RecoveryGrant, CodeError>> {
    await this.wait();
    const handle = `grant-${++this.sequence}`;
    const result = codeOutcome(input.code, { handle });
    if (result.ok) this.grants.add(handle);
    return result;
  }

  async completeRecovery(grant: RecoveryGrant, password: string): Promise<ServiceResult<RecoveryCompletion, RecoveryCompleteError>> {
    await this.wait();
    if (!this.grants.has(grant.handle)) return fail("session_expired");
    if (password === PREVIEW_REGISTRATION.passwords.weak) return fail("weak_password");
    this.grants.delete(grant.handle);
    // The update applies but its answer is lost: repeating it finds the grant used.
    if (password === PREVIEW_REGISTRATION.passwords.unknown) return fail("outcome_unknown");
    if (password === PREVIEW_REGISTRATION.passwords.recoveryExpired) return fail("session_expired");
    return ok({ otherSessionsSignedOut: password !== PREVIEW_REGISTRATION.passwords.othersRemain });
  }

  async discardRecovery(grant: RecoveryGrant): Promise<void> {
    this.grants.delete(grant.handle);
  }

  private wait(): Promise<void> {
    return this.delayMs > 0 ? new Promise((resolve) => setTimeout(resolve, this.delayMs)) : Promise.resolve();
  }
}

function suffix(phone: string): string {
  return phone.slice(-4);
}

function codeOutcome<T>(code: string, value: T): ServiceResult<T, CodeError> {
  if (code === PREVIEW_REGISTRATION.validCode) return ok(value);
  return fail(code === PREVIEW_REGISTRATION.expiredCode ? "expired_code" : "invalid_code");
}
