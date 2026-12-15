# Edra Student sign-in, account creation and recovery

Phone and password sign-in over the [session infrastructure](infrastructure.md#session-and-secure-storage), with account creation and password recovery screens behind a typed service boundary. The trusted transport for creation and recovery is not bound yet (see [Integration](#integration)); until it is, production offers sign-in only. Student setup is a later milestone.

## Flow

`RootScreen` (the production `Bootstrap` route) follows `rootContent(state, signingIn)`:

| Session | Shows |
| --- | --- |
| `unconfigured`, `restoring`, `restoreFailed`, `ending` | `BootstrapScreen`: title and session status (`Try again` after a failed restore) |
| `signedOut`, or a sign-in still establishing its account | `SignInScreen` |
| `authenticated` | `SignedInScreen`: temporary landing with **Sign out** |

A stored session restores at launch without showing sign-in. Every sign-out, including one observed from the SDK or a rejected session, returns to a fresh sign-in form: nothing typed for an earlier account survives. The pending invitation stays in secure storage throughout.

## Sign-in screen

- Hero with the open-book artwork and the Edra wordmark, **Welcome back**, **Mobile number** with a `+20` prefix that hides when a country code or local leading zero is entered, **Password** with a lock icon and a Show/Hide password button, and a full-width **Sign in** button. Light and true-black dark appearances; the hero keeps the dark artwork gradient (light status bar) in both.
- The phone keyboard is a phone pad; **Next** moves to the password and **Go** submits. Content scrolls above the keyboard (iOS keyboard insets, Android `KeyboardAvoidingView`) and taps on controls work while the keyboard is open. Fields use `username` and `current-password` autofill so password managers pair them.
- `SignInForm` validates on submit: an Egyptian mobile number (the web's normalization: `+20`, `0020`, `20` or a leading `0`, spaces and punctuation, Arabic-Indic and Persian digits) and a non-empty password. Sign-in accepts any existing password; the new-password policy belongs to creation and recovery. Each error clears when its field changes, and focus moves to the first field to fix. Errors are announced on iOS and use live regions on Android.
- Failures: incorrect mobile number or password (clears the password and focuses it), unverified number, too many attempts, no connection, or a generic failure. The phone is kept. Repeated taps while signing in do nothing.
- **Unverified number** (`phone_not_confirmed`, an unfinished signup): a warning "Verify your mobile number to finish creating your account." with **Verify number**, which opens account creation with the number filled in. Proving the number there finishes the account under the web's takeover rules. Without a bound service the status shows with no action.
- **Forgot password?** and **New to Edra? Create account** render only when a registration service is bound. A finished flow returns here with the number filled in and a notice (account created, or password updated).

## Authority and session

- `AuthAuthority.signIn(phone, password)` calls `signInWithPassword` inside the authority's mutation queue, so it never interleaves with a sign-out clearing an earlier session. Errors are classified by type and auth-server code (`classifySignInError`), never by message.
- Only ordinary password sessions count as a signed-in student. A session whose access token records an `otp`, `recovery` or `magiclink` method is refused (the database refuses them too, in `edra_auth.session_allowed`): sign-in clears it and fails, restore treats it as signed out (clearing it), and its identity events end ordinary account access. Recovery credentials never become ordinary access.
- `SessionController.signIn()` runs only from `signedOut`, one at a time. After a credential-clearing sign-out, the controller ignores observed identities (stale SDK events can't revive the signed-out account); an explicit sign-in is the only way back, and it lifts that fence. While it runs, observed identities are left to its result. The account is exposed through the transition queue with a new `AccountScope`; `signingIn` stays true until then, so the form stays up without a status flash.
- A sign-out during an in-flight sign-in cancels it: the authority clears the new session after storing it, and the form shows nothing.

## Account creation

`CreateAccount` route (`CreateAccountHost` → `CreateAccountScreen` over `CreateAccountFlow`), pushed above `Bootstrap`. Compact open-book hero with a round **Back** button.

1. **Create account**: First name, Last name, Mobile number (`+20` prefix), Password (lock icon, Show/Hide, `new-password` autofill), **Continue**, **Already have an account? Sign in**. Validation follows the web `signUpSchema`: trimmed names of 1–50 characters, the Egyptian number normalization, and the new-password policy (8–72 characters, never trimmed). The full name is `First Last`.
2. **Verify your number** (WhatsApp, the web's inbound-first signup): `startSignup` returns a challenge bound to this attempt by a claim secret. **Open WhatsApp** opens only a `https://wa.me/<digits>` link from the service; the student sends the prefilled message from the number being registered. The status is checked every 3 s while the screen is focused and the app is active, and once immediately when the app returns from WhatsApp; checks stop in the background. The screen shows **Waiting for your message…** with the time left, and **Can't reach Edra. Still waiting for your message.** after two failed checks (it keeps waiting).
   - `verified`: **Number verified. Creating your account…**; `completeSignup` with the in-memory password. Transient failures (`unavailable`, `network`) offer **Try again** with the same completion (the service released the claim). `weak_password` asks for another password (**Choose a password**) against the same verified challenge.
   - `expired`, `locked`, `superseded`, `not_found`: the message, and **Create a new link** after the service's `retryAt`. Past expiry plus the 5-minute delivery grace the link expires locally without a request.
   - `completed`, `already_registered`: **Sign in**. `conflict`: contact the academy, **Back**.
3. **Code fallback**: when the start answers `use_code`, `startCodeSignup` registers the unconfirmed account and the screen asks for the six-digit code (one input with one-time-code/SMS autofill drawn as six boxes; Arabic-Indic and Persian digits accepted; verifies on the sixth digit). **Resend code** after 60 s. Wrong and expired codes clear the code.
4. After the account exists the flow signs in through `SessionController.signIn` (an ordinary password session only) and returns to the root. If that sign-in doesn't finish, sign-in opens with the number and "Account created. Sign in to continue."

Back from a verification step returns to the form with the details kept and abandons the challenge or code; back while the account is being created does nothing. The iOS back swipe is enabled only on the form; Android hardware back steps through the flow first. The claim, password and code live only in the flow object and are cleared on back, completion and when the route closes; nothing is persisted, so an app restart while in WhatsApp starts over (an unclaimed verified challenge creates nothing). Repeated taps submit once; late results after back or close are ignored.

## Password recovery

`RecoverPassword` route (`RecoveryHost` → `RecoveryScreen` over `RecoveryFlow`):

1. **Reset password**: Mobile number, **Send code**. `requestRecoveryCode` must answer alike for unknown numbers.
2. **Recovery code**: the number, six code boxes, **Verify code**, **Resend code** after 60 s.
3. **New password**: New password and Confirm new password (same policy; must match), **Update password**. Success signs out every session of the account and returns to sign-in with "Password updated. Sign in with your new password." (or a warning when the service reports other sessions weren't signed out). A refused (`weak_password`, `same_password`) password keeps the grant; `session_expired` returns to the code step with resend allowed at once.

A verified code yields an opaque `RecoveryGrant` held only in the flow. It is never stored, never given to the auth authority and never signs anyone in; the trusted service holds the recovery session (the web keeps it in an httpOnly cookie). Back from the code or password step, or closing the flow, withdraws an unused grant (`discardRecovery`, including a grant that arrives after cancellation) and clears the code and passwords.

## Shared behavior

- iOS announces form failures, notices and the first field to fix; Android uses the alert live regions. State colors always come with text. Status lines are read as one element.
- Route params carry nothing; the number and notice cross between sign-in and the flows through the in-memory `AuthHandoff` (`services.authHandoff`), taken once and cleared when sign-in closes.
- Neither flow touches `LinkIntake`; a pending invitation stays pending through creation, recovery and the resulting sign-in.
- Nothing is logged.

## Integration

`AppServices.registration` (`src/services.tsx`) is `null`: no trusted native transport exists yet. Binding it is the only change needed to enable the links and routes. The contract is `RegistrationService` in `src/auth/registration.ts`; it follows the web's verification module (`web/src/modules/verification`) and auth recovery (`web/src/modules/auth/recovery.ts`). The minimal trusted API the binding needs, all unauthenticated, JSON, over the existing API origin, with secrets only in request bodies and never in URLs or logs:

| Operation | Web behavior to expose | Response the app maps |
| --- | --- | --- |
| `startSignup(phone, fullName)` | `startSignupVerification` | `SignupChallenge` (`id`, `claim`, `phone`, `link` as `https://wa.me/…`, `expiresAt`, `retryAt`) or `use_code`/`invalid_request`/`cooldown`/`rate_limited`/`unavailable` |
| `readSignup(id, claim)` | `readSignupVerification` | `SignupStatus` |
| `completeSignup(id, claim, password)` | `completeSignupVerification` | `{ phone }` or its refusal codes |
| `startCodeSignup`, `resendSignupCode`, `verifySignupCode` | Supabase `signUp`/`resend`/`verifyOtp` as `web/src/modules/auth/client.ts` | success or a `CodeError`; a phone-code session must not reach the app's session store (verify server-side or with a non-persisted client, then discard it) |
| `requestRecoveryCode`, `verifyRecoveryCode`, `completeRecovery`, `discardRecovery` | `/auth/recover/verify` and `/auth/recover` | an opaque, single-use, short-lived grant (10 minutes, bound to the number) instead of the web's cookie; completion reports whether the global sign-out succeeded |

Error codes are stable strings (never message text); the binding maps transport failures to `network` and never throws. Requester rate limits must account for native clients. Supabase's `phone_not_confirmed` on password sign-in is already handled. Test the binding against registered synthetic numbers on the development project; real WhatsApp delivery needs a controlled phone.

## Integration points

- **Milestone 06 (setup)**: add a setup state to `rootContent` between `authenticated` and the landing, driven by the student's setup status from the trusted API. Replace `SignedInScreen` with setup and then Home.
- **Joining**: `LinkIntake` keeps the pending invitation through sign-in, account creation, recovery and sign-out; resolve it for whichever account is established.

## Verification

`npm test` covers the form, phone normalization, error classification, session acceptance and the controller's sign-in transitions (`src/auth/session.test.ts`, `src/auth/signIn.test.ts`, `src/auth/phone.test.ts`, `src/features/auth/signInForm.test.ts`), and the creation and recovery controllers with a manual clock and scripted service: polling, background pause and resume, offline checks, local expiry, every challenge and completion outcome, retry, new links after `retryAt`, password refusal, code fallback and cooldowns, grant withdrawal, cancellation, late results and secret clearing (`src/features/registration/*.test.ts`).

In development, **Sign-in preview** exercises the screen without a backend: any valid number with password `preview-success`, `preview-offline`, `preview-limited`, `preview-error` or `preview-unverified`; any other password is rejected as incorrect. Its links open **Create account preview** and **Recovery preview** (also in the developer menu), the production screens over `PreviewRegistrationService` (`src/dev/previewRegistration.ts`), which never contacts a service or stores a session:

- Signup by the number's last four digits: `0000` code fallback, `1111` wait before a new link, `2222` too many attempts, `3333` no connection, `4444` locked, `5555` first link expires, `6666` already registered, `7777` refused, `8888` creation fails once, `9999` two failed checks; any other number verifies after **Open WhatsApp** (the preview never opens the link). **Expire link (preview)** expires open links. Password `preview-weak` is refused.
- Codes: `246810` is accepted, `000000` has expired, anything else is incorrect.
- Recovery by last four digits: `1111` not delivered, `2222` too many attempts, `3333` no connection. New password `preview-same` (same as before), `preview-weak`, `preview-expire` (recovery expired) or `preview-others` (other devices stay signed in).

`export:verify` fails if a production bundle contains any preview password, scenario, token or label, and requires the sign-in, creation and recovery copy in both platform bundles. **Production flow** uses the configured Supabase project. Keyboard placement, autofill (including one-time codes), WhatsApp hand-off and return, VoiceOver/TalkBack, large text, both appearances and real sign-in, creation and recovery need device and backend verification.
