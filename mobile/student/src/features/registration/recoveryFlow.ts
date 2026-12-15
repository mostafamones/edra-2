import { normalizeEgyptianPhone } from "../../auth/phone.ts";
import {
  CODE_RESEND_SECONDS,
  parseTime,
  type CodeError,
  type RecoveryCompleteError,
  type RecoveryGrant,
  type RegistrationService,
  type ServiceResult,
} from "../../auth/registration.ts";
import { systemClock, type Clock } from "../../core/clock.ts";
import { Model } from "../../core/model.ts";
import {
  REGISTRATION_MESSAGES,
  codeError,
  codeInput,
  codeMessage,
  newPasswordError,
  recoveryCompleteMessage,
} from "./validation.ts";

/** `phone` → `code` → `password` → `done`. */
export type RecoveryStep = "phone" | "code" | "password" | "done";

export type RecoveryFocus = "phone" | "code" | "password" | "confirm" | null;

/** The flow finished: continue on the sign-in screen with the phone and a notice. */
export type RecoveryOutcome = Readonly<{ phone: string; notice: string; warning: boolean }>;

export type RecoveryDependencies = Readonly<{
  service: RegistrationService;
  clock?: Clock;
  initialPhone?: string;
  /**
   * The password changed and the server revoked the account's sessions: clear any local account data
   * (the session's sign-out). Never touches the pending invitation.
   */
  onPasswordChanged?: () => void | Promise<void>;
}>;

async function settle<T, E extends string>(run: () => Promise<ServiceResult<T, E>>, fallback: E): Promise<ServiceResult<T, E>> {
  try {
    return await run();
  } catch {
    return { ok: false, error: fallback };
  }
}

/**
 * Forgotten-password recovery, isolated from the student session. A verified code yields an opaque grant
 * held only here (the service keeps the single-use recovery ticket in memory); it is never stored, never
 * given to the auth authority and never signs the student in. Setting the password signs out every session
 * of the account, so the student signs in again with the new password. Leaving the flow discards an unused
 * grant. An unanswered password update is reported as unknown and can be repeated with the same grant; if
 * the repeat finds the ticket used, the password may have changed and the student is sent to sign in.
 */
export class RecoveryFlow extends Model {
  step: RecoveryStep = "phone";
  phone: string;
  code = "";
  password = "";
  confirmPassword = "";

  phoneError: string | null = null;
  codeError: string | null = null;
  passwordError: string | null = null;
  confirmError: string | null = null;
  formError: string | null = null;
  notice: string | null = null;
  busy = false;
  outcome: RecoveryOutcome | null = null;

  /** The normalized number the code was sent to. */
  verifyingPhone: string | null = null;
  /** Epoch milliseconds before which a new code can't be requested. */
  resendAt: number | null = null;

  private grant: RecoveryGrant | null = null;
  /** A password update was sent with the current grant and its outcome is unknown. */
  private uncertain = false;
  private controller = new AbortController();
  private readonly onPasswordChanged: RecoveryDependencies["onPasswordChanged"];
  private disposed = false;
  private epoch = 0;
  private readonly service: RegistrationService;
  private readonly clock: Clock;

  constructor(deps: RecoveryDependencies) {
    super();
    this.service = deps.service;
    this.onPasswordChanged = deps.onPasswordChanged;
    this.clock = deps.clock ?? systemClock;
    this.phone = deps.initialPhone ?? "";
  }

  /** True while a verified grant is held (for tests and the step view; the grant itself never leaves). */
  get verified(): boolean {
    return this.grant !== null;
  }

  setPhone(value: string): void {
    this.phone = value;
    this.phoneError = null;
    this.formError = null;
    this.changed();
  }

  setCode(value: string): void {
    this.code = codeInput(value);
    this.codeError = null;
    this.formError = null;
    this.changed();
  }

  setPassword(value: string): void {
    this.password = value;
    this.passwordError = null;
    this.formError = null;
    this.changed();
  }

  setConfirmPassword(value: string): void {
    this.confirmPassword = value;
    this.confirmError = null;
    this.formError = null;
    this.changed();
  }

  async requestCode(): Promise<RecoveryFocus> {
    if (this.busy || this.disposed || this.step !== "phone") return null;
    const phone = normalizeEgyptianPhone(this.phone);
    this.phoneError = phone ? null : this.phone.trim() ? REGISTRATION_MESSAGES.phoneInvalid : REGISTRATION_MESSAGES.phoneRequired;
    this.formError = null;
    if (!phone) {
      this.changed();
      return "phone";
    }
    const epoch = this.epoch;
    this.busy = true;
    this.changed();
    const signal = this.controller.signal;
    const result = await settle(() => this.service.requestRecoveryCode(phone, { signal }), "network" as CodeError);
    if (epoch !== this.epoch) return null;
    this.busy = false;
    if (!result.ok) {
      this.formError = codeMessage(result.error);
      this.changed();
      return null;
    }
    this.verifyingPhone = phone;
    this.code = "";
    this.resendAt = this.clock.now() + CODE_RESEND_SECONDS * 1000;
    this.step = "code";
    this.changed();
    return "code";
  }

  async resendCode(): Promise<void> {
    if (this.busy || this.step !== "code" || !this.verifyingPhone) return;
    if (this.resendAt !== null && this.clock.now() < this.resendAt) return;
    const epoch = this.epoch;
    const phone = this.verifyingPhone;
    this.busy = true;
    this.formError = null;
    this.notice = null;
    this.changed();
    const signal = this.controller.signal;
    const result = await settle(() => this.service.requestRecoveryCode(phone, { signal }), "network" as CodeError);
    if (epoch !== this.epoch) return;
    this.busy = false;
    if (result.ok) {
      this.resendAt = this.clock.now() + CODE_RESEND_SECONDS * 1000;
      this.code = "";
      this.codeError = null;
      this.notice = REGISTRATION_MESSAGES.codeResent;
    } else {
      this.formError = codeMessage(result.error);
    }
    this.changed();
  }

  async verifyCode(): Promise<RecoveryFocus> {
    if (this.busy || this.step !== "code" || !this.verifyingPhone) return null;
    this.codeError = codeError(this.code);
    this.formError = null;
    this.notice = null;
    if (this.codeError) {
      this.changed();
      return "code";
    }
    const epoch = this.epoch;
    const phone = this.verifyingPhone;
    this.busy = true;
    this.changed();
    const signal = this.controller.signal;
    const result = await settle(() => this.service.verifyRecoveryCode({ phone, code: this.code }, { signal }), "network" as CodeError);
    if (epoch !== this.epoch) {
      // Cancelled while verifying: a late grant is withdrawn, never kept.
      if (result.ok) void this.service.discardRecovery(result.value).catch(() => {});
      return null;
    }
    this.busy = false;
    this.code = "";
    if (!result.ok) {
      if (result.error === "invalid_code" || result.error === "expired_code") {
        this.codeError = codeMessage(result.error);
        this.changed();
        return "code";
      }
      this.formError = codeMessage(result.error);
      this.changed();
      return null;
    }
    this.grant = result.value;
    this.uncertain = false;
    this.step = "password";
    this.changed();
    return "password";
  }

  async submitPassword(): Promise<RecoveryFocus> {
    if (this.busy || this.step !== "password" || !this.grant || !this.verifyingPhone) return null;
    this.passwordError = newPasswordError(this.password);
    this.confirmError = this.passwordError
      ? null
      : !this.confirmPassword
        ? REGISTRATION_MESSAGES.confirmRequired
        : this.confirmPassword !== this.password
          ? REGISTRATION_MESSAGES.confirmMismatch
          : null;
    this.formError = null;
    if (this.passwordError || this.confirmError) {
      this.changed();
      return this.passwordError ? "password" : "confirm";
    }
    const epoch = this.epoch;
    const grant = this.grant;
    const phone = this.verifyingPhone;
    const expiresAt = grant.expiresAt ? parseTime(grant.expiresAt) : null;
    const signal = this.controller.signal;
    this.busy = true;
    this.changed();
    const result: ServiceResult<{ otherSessionsSignedOut: boolean }, RecoveryCompleteError> =
      expiresAt !== null && this.clock.now() >= expiresAt && !this.uncertain
        ? { ok: false, error: "session_expired" }
        : await settle(() => this.service.completeRecovery(grant, this.password, { signal }), "network" as RecoveryCompleteError);
    if (epoch !== this.epoch) return null;
    this.busy = false;
    if (result.ok) {
      this.grant = null;
      this.uncertain = false;
      this.clearSecrets();
      void Promise.resolve()
        .then(() => this.onPasswordChanged?.())
        .catch(() => {});
      this.step = "done";
      this.outcome = result.value.otherSessionsSignedOut
        ? { phone, notice: REGISTRATION_MESSAGES.passwordUpdated, warning: false }
        : { phone, notice: REGISTRATION_MESSAGES.passwordUpdatedOthersRemain, warning: true };
      this.changed();
      return null;
    }
    const error = result.error;
    if (error === "outcome_unknown") {
      // The same grant may be sent again: it answers `session_expired` if this one applied.
      this.uncertain = true;
      this.formError = recoveryCompleteMessage(error);
      this.changed();
      return null;
    }
    if (error === "session_expired" && this.uncertain) {
      // The earlier unanswered update most likely changed the password and revoked the ticket.
      this.grant = null;
      this.uncertain = false;
      this.clearSecrets();
      void Promise.resolve()
        .then(() => this.onPasswordChanged?.())
        .catch(() => {});
      this.step = "done";
      this.outcome = { phone, notice: REGISTRATION_MESSAGES.passwordMaybeChanged, warning: true };
      this.changed();
      return null;
    }
    if (error === "session_expired") {
      // The grant is gone: request a new code (immediately allowed).
      this.grant = null;
      this.clearSecrets();
      this.step = "code";
      this.resendAt = null;
      this.formError = recoveryCompleteMessage(error);
      this.changed();
      return null;
    }
    if (error === "weak_password") {
      this.passwordError = recoveryCompleteMessage(error);
      this.confirmPassword = "";
      this.changed();
      return "password";
    }
    this.formError = recoveryCompleteMessage(error);
    this.changed();
    return null;
  }

  /**
   * Back within the flow; `false` closes it. The code step returns to the number; the password step
   * withdraws the grant and returns to the number too (a used code can't be entered again).
   */
  back(): boolean {
    if (this.disposed || this.step === "phone" || this.step === "done") return false;
    this.discard();
    this.step = "phone";
    this.changed();
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.discard();
  }

  private discard(): void {
    this.epoch += 1;
    this.controller.abort();
    this.controller = new AbortController();
    this.uncertain = false;
    const grant = this.grant;
    this.grant = null;
    if (grant) void this.service.discardRecovery(grant).catch(() => {});
    this.busy = false;
    this.clearSecrets();
    this.codeError = null;
    this.passwordError = null;
    this.confirmError = null;
    this.formError = null;
    this.notice = null;
    this.verifyingPhone = null;
    this.resendAt = null;
  }

  private clearSecrets(): void {
    this.code = "";
    this.password = "";
    this.confirmPassword = "";
  }
}
