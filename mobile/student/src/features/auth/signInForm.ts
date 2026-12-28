import { normalizeEgyptianPhone } from "../../auth/phone.ts";
import type { SignInResult } from "../../auth/session.ts";
import { Model } from "../../core/model.ts";

export const SIGN_IN_MESSAGES = {
  phoneRequired: "Enter your mobile number.",
  phoneInvalid: "Enter a valid Egyptian mobile number.",
  passwordRequired: "Enter your password.",
  invalidCredentials: "Incorrect mobile number or password.",
  phoneNotConfirmed: "Verify your mobile number to finish creating your account.",
  studentAccountRequired: "Edra Student is for student accounts.",
  sessionNotAllowed: "This account can't sign in right now.",
  sessionEnded: "Your session has ended. Sign in again.",
  rateLimited: "Too many attempts. Wait a moment and try again.",
  network: "Can't reach Edra. Check your connection and try again.",
  other: "Couldn't sign in. Try again.",
} as const;

/** `normalizedPhone` is `+201XXXXXXXXX`. */
export type SubmitSignIn = (normalizedPhone: string, password: string) => Promise<SignInResult>;

/** Where focus should go after a submission: the first field to fix, or nowhere. */
export type SignInFocus = "phone" | "password" | null;

/**
 * Sign-in form state, independent of the view. Validates locally (an Egyptian mobile number and a
 * non-empty password; the new-password policy applies only to account creation and recovery), submits once
 * at a time and maps typed failures to copy. Field errors appear on submit and clear when that field
 * changes. The password is never trimmed and is dropped after success or a credential rejection.
 */
export class SignInForm extends Model {
  phone = "";
  password = "";
  phoneError: string | null = null;
  passwordError: string | null = null;
  formError: string | null = null;
  /** The last attempt found an account whose number isn't verified yet. */
  verificationRequired = false;
  /** A confirmation carried over from another flow (account created, password updated). */
  notice: Readonly<{ message: string; warning: boolean }> | null = null;
  submitting = false;
  private disposed = false;
  private readonly submitSignIn: SubmitSignIn;

  constructor(submitSignIn: SubmitSignIn) {
    super();
    this.submitSignIn = submitSignIn;
  }

  setPhone(value: string): void {
    this.phone = value;
    this.phoneError = null;
    this.formError = null;
    this.verificationRequired = false;
    this.changed();
  }

  /**
   * Continues from account creation or recovery: the number they used, an empty password and their notice.
   * Ignored while signing in.
   */
  prefill(phone: string, notice: SignInForm["notice"]): void {
    if (this.submitting) return;
    this.phone = phone;
    this.password = "";
    this.phoneError = null;
    this.passwordError = null;
    this.formError = null;
    this.verificationRequired = false;
    this.notice = notice;
    this.changed();
  }

  setPassword(value: string): void {
    this.password = value;
    this.passwordError = null;
    this.formError = null;
    this.changed();
  }

  async submit(): Promise<SignInFocus> {
    if (this.submitting || this.disposed) return null;
    const phone = normalizeEgyptianPhone(this.phone);
    this.phoneError = phone
      ? null
      : this.phone.trim()
        ? SIGN_IN_MESSAGES.phoneInvalid
        : SIGN_IN_MESSAGES.phoneRequired;
    this.passwordError = this.password ? null : SIGN_IN_MESSAGES.passwordRequired;
    this.formError = null;
    this.verificationRequired = false;
    this.notice = null;
    if (!phone || this.passwordError) {
      this.changed();
      return !phone ? "phone" : "password";
    }

    this.submitting = true;
    this.changed();
    let result: SignInResult;
    try {
      result = await this.submitSignIn(phone, this.password);
    } catch {
      result = { ok: false, failure: "other" };
    }
    if (this.disposed) return null;
    this.submitting = false;
    let focus: SignInFocus = null;
    if (result.ok) {
      this.password = "";
    } else if (result.failure === "invalidCredentials") {
      this.password = "";
      this.formError = SIGN_IN_MESSAGES.invalidCredentials;
      focus = "password";
    } else if (result.failure === "phoneNotConfirmed") {
      this.password = "";
      this.verificationRequired = true;
      this.formError = SIGN_IN_MESSAGES.phoneNotConfirmed;
    } else if (result.failure === "studentAccountRequired") {
      this.password = "";
      this.formError = SIGN_IN_MESSAGES.studentAccountRequired;
    } else if (result.failure === "sessionNotAllowed") {
      this.password = "";
      this.formError = SIGN_IN_MESSAGES.sessionNotAllowed;
    } else if (result.failure !== "cancelled") {
      this.formError =
        result.failure === "rateLimited"
          ? SIGN_IN_MESSAGES.rateLimited
          : result.failure === "network"
            ? SIGN_IN_MESSAGES.network
            : SIGN_IN_MESSAGES.other;
    }
    this.changed();
    return focus;
  }

  /** The screen is showing the form (again, after a development remount). */
  activate(): void {
    this.disposed = false;
  }

  /** The screen closed: drop the password and ignore a late result. */
  dispose(): void {
    this.disposed = true;
    this.password = "";
  }
}
