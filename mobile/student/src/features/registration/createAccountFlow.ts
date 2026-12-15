import { normalizeEgyptianPhone } from "../../auth/phone.ts";
import {
  CODE_RESEND_SECONDS,
  SIGNUP_DELIVERY_GRACE_MS,
  isWhatsAppLink,
  parseTime,
  type CodeError,
  type RegistrationService,
  type ServiceResult,
  type SignupChallenge,
  type SignupCompleteError,
  type SignupStatus,
} from "../../auth/registration.ts";
import type { SignInResult } from "../../auth/session.ts";
import { systemClock, type Clock } from "../../core/clock.ts";
import { Model } from "../../core/model.ts";
import {
  REGISTRATION_MESSAGES,
  codeError,
  codeInput,
  codeMessage,
  fullName,
  nameError,
  newPasswordError,
  signupOutcomeMessage,
  signupStartMessage,
} from "./validation.ts";

/**
 * - `form`: names, mobile number and password.
 * - `whatsapp`: the inbound challenge (send the prefilled message, then the account is created).
 * - `code`: the outbound six-digit code fallback when inbound signup isn't enabled.
 * - `password`: the number is verified but the service refused the password; choose another.
 * - `finishing`: signing in with the new account.
 * - `done`: see `outcome`.
 */
export type CreateAccountStep = "form" | "whatsapp" | "code" | "password" | "finishing" | "done";

/**
 * The WhatsApp challenge, as last reported by the service:
 * - `waiting`: checking for the message while the screen is active.
 * - `verified`: the message arrived; the account is being created.
 * - `retry`: creating the account failed transiently; the same completion can be retried.
 * - `restart`: expired, locked, superseded, unknown or refused as invalid; only a new link helps.
 * - `signInInstead`: the number already has an account, or this signup already finished.
 * - `blocked`: the service refuses an account for this number (contact the academy).
 */
export type WhatsAppState = "waiting" | "verified" | "retry" | "restart" | "signInInstead" | "blocked";

/**
 * `signedIn`: the new account is the current session. `signIn`: the account exists but signing in didn't
 * finish (or the number already had one); continue on the sign-in screen with the phone and an optional notice.
 */
export type CreateAccountOutcome =
  | Readonly<{ kind: "signedIn" }>
  | Readonly<{ kind: "signIn"; phone: string; notice: string | null }>;

export type CreateAccountFocus = "firstName" | "lastName" | "phone" | "password" | "code" | null;

export type CreateAccountDependencies = Readonly<{
  service: RegistrationService;
  /** The session's password sign-in (`SessionController.signIn`) with a normalized phone. */
  signIn: (phone: string, password: string) => Promise<SignInResult>;
  /** Opens a validated WhatsApp link with the system. */
  openLink: (url: string) => Promise<void>;
  clock?: Clock;
  /** A number to continue with, for example after sign-in reported it unconfirmed. */
  initialPhone?: string;
}>;

/** Status checks while the challenge screen is in front, as on the web. */
export const SIGNUP_POLL_MS = 3000;
/** Consecutive failed checks before the screen says it can't reach Edra. */
const OFFLINE_AFTER = 2;

/** `invalid_request`: the server refuses this challenge's request as sent; repeating it can't help. */
const RESTARTABLE = new Set<string>(["expired", "locked", "superseded", "not_found", "invalid_request"]);
const SIGN_IN_INSTEAD = new Set<string>(["already_registered"]);

async function settle<T, E extends string>(run: () => Promise<ServiceResult<T, E>>, fallback: E): Promise<ServiceResult<T, E>> {
  try {
    return await run();
  } catch {
    return { ok: false, error: fallback };
  }
}

/**
 * Account creation, following the web's trusted behavior: an inbound WhatsApp challenge bound to this
 * attempt by a claim secret, with the outbound code signup as the fallback when the service answers
 * `use_code`. The claim, password and code live only in this object and are dropped on cancellation,
 * completion and disposal; nothing is persisted, so an app restart starts over. After the account exists
 * the flow signs in through the session (ordinary password session only). It never touches the pending
 * invitation.
 */
export class CreateAccountFlow extends Model {
  step: CreateAccountStep = "form";
  firstName = "";
  lastName = "";
  phone: string;
  password = "";
  code = "";

  firstNameError: string | null = null;
  lastNameError: string | null = null;
  phoneError: string | null = null;
  passwordError: string | null = null;
  codeError: string | null = null;
  /** Form- or step-level failure. */
  formError: string | null = null;
  /** Neutral confirmation, such as a resent code. */
  notice: string | null = null;
  /** The number already has an account: offer Sign in. */
  signInSuggested = false;

  whatsapp: WhatsAppState = "waiting";
  /** Status checks are failing; the screen keeps waiting and says so. */
  offline = false;
  busy = false;
  outcome: CreateAccountOutcome | null = null;

  /** The number being verified, normalized. */
  verifyingPhone: string | null = null;
  /** Epoch milliseconds: challenge expiry, earliest new link, earliest code resend. */
  expiresAt: number | null = null;
  retryAt: number | null = null;
  resendAt: number | null = null;

  private challenge: SignupChallenge | null = null;
  private submittedName = { first: "", last: "" };
  /** Epoch milliseconds before which the server asked not to start another signup (`429 THROTTLED`). */
  private startBlockedUntil: number | null = null;
  /** Aborts the requests of the current attempt when it is cancelled. */
  private controller = new AbortController();
  private active = false;
  private disposed = false;
  private checking = false;
  private failures = 0;
  private timer: unknown = null;
  /** Bumped by every cancellation; results of older work are ignored. */
  private epoch = 0;
  private readonly deps: CreateAccountDependencies;
  private readonly clock: Clock;

  constructor(deps: CreateAccountDependencies) {
    super();
    this.deps = deps;
    this.clock = deps.clock ?? systemClock;
    this.phone = deps.initialPhone ?? "";
  }

  setFirstName(value: string): void {
    this.firstName = value;
    this.firstNameError = null;
    this.clearFormFeedback();
  }

  setLastName(value: string): void {
    this.lastName = value;
    this.lastNameError = null;
    this.clearFormFeedback();
  }

  setPhone(value: string): void {
    this.phone = value;
    this.phoneError = null;
    this.clearFormFeedback();
  }

  setPassword(value: string): void {
    this.password = value;
    this.passwordError = null;
    this.formError = null;
    this.changed();
  }

  setCode(value: string): void {
    this.code = codeInput(value);
    this.codeError = null;
    this.formError = null;
    this.changed();
  }

  /** Validates the form and opens the verification step. */
  async submit(): Promise<CreateAccountFocus> {
    if (this.busy || this.disposed || this.step !== "form") return null;
    const phone = normalizeEgyptianPhone(this.phone);
    this.firstNameError = nameError(this.firstName, "first");
    this.lastNameError = nameError(this.lastName, "last");
    this.phoneError = phone ? null : this.phone.trim() ? REGISTRATION_MESSAGES.phoneInvalid : REGISTRATION_MESSAGES.phoneRequired;
    this.passwordError = newPasswordError(this.password);
    this.formError = null;
    this.signInSuggested = false;
    const focus: CreateAccountFocus = this.firstNameError
      ? "firstName"
      : this.lastNameError
        ? "lastName"
        : !phone
          ? "phone"
          : this.passwordError
            ? "password"
            : null;
    if (focus || !phone) {
      this.changed();
      return focus;
    }
    if (this.startBlockedUntil !== null && this.clock.now() < this.startBlockedUntil) {
      this.formError = REGISTRATION_MESSAGES.cooldown;
      this.changed();
      return null;
    }
    this.submittedName = { first: this.firstName.trim(), last: this.lastName.trim() };
    return this.begin(phone);
  }

  /** Records whether the screen is in front and the app active. Checks resume at once when it returns. */
  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (active) void this.check();
    else this.cancelTimer();
  }

  /** Opens the challenge's WhatsApp link. Only a `wa.me` link from the service is ever opened. */
  async openWhatsApp(): Promise<void> {
    const link = this.challenge?.link;
    if (!link || this.whatsapp !== "waiting") return;
    if (!isWhatsAppLink(link)) {
      this.formError = REGISTRATION_MESSAGES.unavailable;
      this.changed();
      return;
    }
    try {
      await this.deps.openLink(link);
    } catch {
      this.formError = "Couldn't open WhatsApp.";
      this.changed();
    }
  }

  /** After a transient completion failure: retry the same completion (the service released the claim). */
  async retry(): Promise<void> {
    if (this.busy || this.step !== "whatsapp" || this.whatsapp !== "retry") return;
    await this.complete();
  }

  /** A new link for the same details once the old one can't complete. */
  async newLink(): Promise<void> {
    if (this.busy || this.step !== "whatsapp" || this.whatsapp !== "restart" || !this.verifyingPhone) return;
    if (this.retryAt !== null && this.clock.now() < this.retryAt) return;
    if (this.startBlockedUntil !== null && this.clock.now() < this.startBlockedUntil) return;
    await this.begin(this.verifyingPhone);
  }

  /** The number is verified but the password was refused: try another one. */
  async submitPassword(): Promise<CreateAccountFocus> {
    if (this.busy || this.step !== "password") return null;
    this.passwordError = newPasswordError(this.password);
    if (this.passwordError) {
      this.changed();
      return "password";
    }
    this.step = "whatsapp";
    return this.complete();
  }

  async verifyCode(): Promise<CreateAccountFocus> {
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
    const result = await settle(() => this.deps.service.verifySignupCode({ phone, code: this.code }, { signal }), "network" as CodeError);
    if (epoch !== this.epoch) return null;
    if (result.ok) {
      this.code = "";
      return this.finish(phone, "code");
    }
    // No answer (or a server failure): the code may have confirmed the number. Find out by signing in.
    if (result.error === "network" || result.error === "unavailable") return this.reconcileCode(phone, result.error);
    this.busy = false;
    return this.codeFailure(result.error);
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
    const result = await settle(() => this.deps.service.resendSignupCode(phone, { signal }), "network" as CodeError);
    if (epoch !== this.epoch) return;
    this.busy = false;
    if (result.ok) {
      this.resendAt = this.clock.now() + CODE_RESEND_SECONDS * 1000;
      this.code = "";
      this.notice = REGISTRATION_MESSAGES.codeResent;
    } else {
      this.formError = codeMessage(result.error);
    }
    this.changed();
  }

  /** Sign in instead (the number already has an account). */
  signInInstead(): void {
    const phone = this.verifyingPhone ?? normalizeEgyptianPhone(this.phone) ?? "";
    this.leave({ kind: "signIn", phone, notice: null });
  }

  /**
   * Back within the flow. Returns `false` when the flow should close. A verification step returns to the
   * form and abandons its challenge or code; nothing is left that could complete later in this app. While
   * the account is being created back does nothing.
   */
  back(): boolean {
    if (this.disposed || this.step === "form" || this.step === "done") return false;
    if (this.step === "finishing" || (this.busy && this.step !== "code")) return true;
    this.resetVerification();
    this.step = "form";
    this.changed();
    return true;
  }

  /** The screen closed: forget every secret and ignore late results. */
  dispose(): void {
    this.disposed = true;
    this.active = false;
    this.resetVerification();
    this.password = "";
  }

  private clearFormFeedback(): void {
    this.formError = null;
    this.signInSuggested = false;
    this.changed();
  }

  private async begin(phone: string): Promise<CreateAccountFocus> {
    const epoch = ++this.epoch;
    this.cancelTimer();
    this.busy = true;
    this.formError = null;
    this.notice = null;
    this.changed();
    const name = this.submittedName;
    const signal = this.controller.signal;
    const started = await settle(
      () => this.deps.service.startSignup({ phone, firstName: name.first, lastName: name.last }, { signal }),
      "network",
    );
    if (epoch !== this.epoch) return null;

    if (started.ok) {
      this.busy = false;
      this.openChallenge(started.value);
      return null;
    }
    if (started.error !== "use_code") {
      this.busy = false;
      if ((started.error === "cooldown" || started.error === "rate_limited") && started.retryAfter) {
        this.startBlockedUntil = this.clock.now() + started.retryAfter * 1000;
      }
      this.formError = signupStartMessage(started.error);
      this.changed();
      return null;
    }

    const password = this.password;
    const coded = await settle(
      () => this.deps.service.startCodeSignup({ phone, fullName: fullName(name.first, name.last), password }, { signal }),
      "network" as CodeError,
    );
    if (epoch !== this.epoch) return null;
    this.busy = false;
    if (!coded.ok) {
      this.step = "form";
      this.formError = codeMessage(coded.error);
      this.signInSuggested = coded.error === "already_registered";
      if (coded.error === "weak_password") {
        this.formError = null;
        this.passwordError = REGISTRATION_MESSAGES.weakPassword;
        this.changed();
        return "password";
      }
      this.changed();
      return null;
    }
    this.challenge = null;
    this.verifyingPhone = phone;
    this.code = "";
    this.resendAt = this.clock.now() + CODE_RESEND_SECONDS * 1000;
    this.step = "code";
    this.changed();
    return "code";
  }

  private openChallenge(challenge: SignupChallenge): void {
    this.challenge = challenge;
    this.verifyingPhone = challenge.phone;
    this.expiresAt = parseTime(challenge.expiresAt);
    this.retryAt = parseTime(challenge.retryAt);
    this.whatsapp = "waiting";
    this.offline = false;
    this.failures = 0;
    this.step = "whatsapp";
    this.changed();
    this.schedule(SIGNUP_POLL_MS);
  }

  private schedule(ms: number): void {
    this.cancelTimer();
    if (!this.active || this.step !== "whatsapp" || this.whatsapp !== "waiting") return;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      void this.check();
    }, ms);
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  /** One status check, then the next is scheduled while still waiting and active. */
  private async check(): Promise<void> {
    const challenge = this.challenge;
    if (!challenge || !this.active || this.checking || this.step !== "whatsapp" || this.whatsapp !== "waiting") return;
    this.cancelTimer();
    // Past expiry plus the delivery grace nothing can still verify it, even if the service is unreachable.
    if (this.expiresAt !== null && this.clock.now() > this.expiresAt + SIGNUP_DELIVERY_GRACE_MS) {
      this.terminal("expired");
      return;
    }
    const epoch = this.epoch;
    this.checking = true;
    const signal = this.controller.signal;
    const result = await settle(() => this.deps.service.readSignup({ id: challenge.id, claim: challenge.claim }, { signal }), "network");
    this.checking = false;
    if (epoch !== this.epoch || this.whatsapp !== "waiting") return;
    if (!result.ok && result.error === "invalid_request") {
      // Refused as sent: polling again would be refused forever.
      this.terminal("invalid_request");
      return;
    }
    if (!result.ok) {
      this.failures += 1;
      const offline = this.failures >= OFFLINE_AFTER;
      if (offline !== this.offline) {
        this.offline = offline;
        this.changed();
      }
      this.schedule(SIGNUP_POLL_MS);
      return;
    }
    this.failures = 0;
    if (this.offline) {
      this.offline = false;
      this.changed();
    }
    const status: SignupStatus = result.value;
    if (status === "pending") this.schedule(SIGNUP_POLL_MS);
    // `completed`: an earlier completion with this claim applied but its answer was lost.
    else if (status === "verified" || status === "completed") await this.complete();
    else this.terminal(status);
  }

  private async complete(): Promise<CreateAccountFocus> {
    const challenge = this.challenge;
    if (!challenge) return null;
    const epoch = this.epoch;
    this.cancelTimer();
    this.whatsapp = "verified";
    this.busy = true;
    this.formError = null;
    this.changed();
    const password = this.password;
    const signal = this.controller.signal;
    const result = await settle(
      () => this.deps.service.completeSignup({ id: challenge.id, claim: challenge.claim, password }, { signal }),
      "network" as SignupCompleteError,
    );
    if (epoch !== this.epoch) return null;
    this.busy = false;
    if (result.ok) return this.finish(result.value.phone);

    const error = result.error;
    // The account was created by an earlier completion with this claim and password: sign in with them.
    if (error === "completed") return this.finish(challenge.phone);
    if (error === "weak_password") {
      this.password = "";
      this.passwordError = REGISTRATION_MESSAGES.weakPassword;
      this.step = "password";
      this.changed();
      return "password";
    }
    if (error === "pending") {
      this.whatsapp = "waiting";
      this.changed();
      this.schedule(SIGNUP_POLL_MS);
      return null;
    }
    if (error === "unavailable" || error === "network") {
      this.whatsapp = "retry";
      this.formError = signupOutcomeMessage(error);
      this.changed();
      return null;
    }
    this.terminal(error);
    return null;
  }

  private terminal(error: Exclude<SignupStatus, "pending" | "verified"> | SignupCompleteError): void {
    this.cancelTimer();
    this.offline = false;
    this.whatsapp = RESTARTABLE.has(error) ? "restart" : SIGN_IN_INSTEAD.has(error) ? "signInInstead" : "blocked";
    this.formError = signupOutcomeMessage(error);
    // A finished challenge can't be used again; keep only what a new link needs.
    if (this.challenge) this.challenge = { ...this.challenge, claim: "" };
    this.changed();
  }

  private codeFailure(error: CodeError): CreateAccountFocus {
    if (error === "invalid_code" || error === "expired_code") {
      this.code = "";
      this.codeError = codeMessage(error);
      this.changed();
      return "code";
    }
    this.formError = codeMessage(error);
    this.signInSuggested = error === "already_registered";
    this.changed();
    return null;
  }

  /**
   * The code check's answer was lost. Signing in with the password settles it: success means the number was
   * confirmed; an unconfirmed number or another unknown keeps the code step (nothing claims the account
   * exists); refused credentials mean this number already had an unconfirmed account that kept its
   * original password.
   */
  private async reconcileCode(phone: string, error: CodeError): Promise<CreateAccountFocus> {
    const epoch = this.epoch;
    let result: SignInResult;
    try {
      result = await this.deps.signIn(phone, this.password);
    } catch {
      result = { ok: false, failure: "other" };
    }
    if (epoch !== this.epoch) return null;
    this.busy = false;
    if (result.ok) {
      this.password = "";
      this.code = "";
      this.step = "done";
      this.outcome = { kind: "signedIn" };
      this.changed();
      return null;
    }
    if (result.failure === "invalidCredentials") {
      this.leave({ kind: "signIn", phone, notice: REGISTRATION_MESSAGES.originalPassword });
      return null;
    }
    this.formError = result.failure === "phoneNotConfirmed" ? REGISTRATION_MESSAGES.codeUnconfirmed : codeMessage(error);
    this.changed();
    return null;
  }

  /** The account exists: sign in through the session with the password still in memory, then forget it. */
  private async finish(phone: string, via: "whatsapp" | "code" = "whatsapp"): Promise<CreateAccountFocus> {
    const epoch = this.epoch;
    this.step = "finishing";
    this.busy = true;
    this.formError = null;
    this.changed();
    const password = this.password;
    let result: SignInResult;
    try {
      result = await this.deps.signIn(phone, password);
    } catch {
      result = { ok: false, failure: "other" };
    }
    if (epoch !== this.epoch) return null;
    this.busy = false;
    this.password = "";
    this.challenge = null;
    if (result.ok) {
      this.step = "done";
      this.outcome = { kind: "signedIn" };
      this.changed();
      return null;
    }
    // The code confirmed an account that existed unconfirmed and kept its original password.
    if (via === "code" && result.failure === "invalidCredentials") {
      this.leave({ kind: "signIn", phone, notice: REGISTRATION_MESSAGES.originalPassword });
      return null;
    }
    // Never claim an account was created when sign-in reports the number unconfirmed.
    const notice = result.failure === "phoneNotConfirmed" ? null : REGISTRATION_MESSAGES.accountCreated;
    // A sign-out or teardown superseded the sign-in; the account exists either way.
    this.leave({ kind: "signIn", phone, notice });
    return null;
  }

  private leave(outcome: CreateAccountOutcome): void {
    this.resetVerification();
    this.password = "";
    this.step = "done";
    this.outcome = outcome;
    this.changed();
  }

  private resetVerification(): void {
    this.epoch += 1;
    this.controller.abort();
    this.controller = new AbortController();
    this.cancelTimer();
    this.challenge = null;
    this.checking = false;
    this.busy = false;
    this.code = "";
    this.codeError = null;
    this.formError = null;
    this.notice = null;
    this.offline = false;
    this.failures = 0;
    this.whatsapp = "waiting";
    this.verifyingPhone = null;
    this.expiresAt = null;
    this.retryAt = null;
    this.resendAt = null;
  }
}
