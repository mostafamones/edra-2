import { Model } from "../../core/model.ts";

/** What a finished or redirected flow leaves for the next screen. Never carries a password, code or claim. */
export type SignInPrefill = Readonly<{ phone: string; notice: Readonly<{ message: string; warning: boolean }> | null }>;
export type CreateAccountPrefill = Readonly<{ phone: string }>;

/**
 * In-memory hand-off between the sign-in screen and the creation and recovery flows, so route params stay
 * free of account data. Each value is taken once. Not persisted: an app restart starts at a clean sign-in.
 */
export class AuthHandoff extends Model {
  private signIn: SignInPrefill | null = null;
  private createAccount: CreateAccountPrefill | null = null;

  /** For the sign-in form. The phone is shown as national digits, so the `+20` prefix stays. */
  offerSignIn(prefill: SignInPrefill): void {
    this.signIn = { ...prefill, phone: nationalDigits(prefill.phone) };
    this.changed();
  }

  takeSignIn(): SignInPrefill | null {
    const value = this.signIn;
    this.signIn = null;
    return value;
  }

  offerCreateAccount(prefill: CreateAccountPrefill): void {
    this.createAccount = { phone: nationalDigits(prefill.phone) };
  }

  takeCreateAccount(): CreateAccountPrefill | null {
    const value = this.createAccount;
    this.createAccount = null;
    return value;
  }

  clear(): void {
    this.signIn = null;
    this.createAccount = null;
  }
}

function nationalDigits(phone: string): string {
  return phone.startsWith("+20") ? phone.slice(3) : phone;
}
