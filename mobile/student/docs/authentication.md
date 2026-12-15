# Edra Student sign-in, account creation and recovery

Phone and password sign-in over the [session infrastructure](infrastructure.md#session-and-secure-storage), with account creation and password recovery bound to Edra's public student onboarding API (`web/docs/api/student-onboarding.md` and its OpenAPI, web commit `9b73e9a7`) (see [Integration](#integration)). Configured builds offer all three; unconfigured builds have no backend and offer none. After every sign-in and restore the root continues with [student setup](setup.md).

## Flow

`RootScreen` (the production `Bootstrap` route) follows `rootContent(state, signingIn)`:

| Session | Shows |
| --- | --- |
| `unconfigured`, `restoring`, `restoreFailed`, `ending` | `BootstrapScreen`: title and session status (`Try again` after a failed restore) |
| `signedOut`, or a sign-in still establishing its account | `SignInScreen` |
| `authenticated` | Student setup, then joining or the [academy landing](joining.md#academy-landing). `SignedInScreen` (Sign out only) remains for unconfigured builds |

A stored session restores at launch without showing sign-in. Every sign-out, including one observed from the SDK or a rejected session, returns to a fresh sign-in form: nothing typed for an earlier account survives. The pending invitation stays in secure storage throughout.

## Sign-in screen

- Hero with the open-book artwork and the Edra wordmark, **Welcome back**, **Mobile number** with a `+20` prefix that hides when a country code or local leading zero is entered, **Password** with a lock icon and a Show/Hide password button, and a full-width **Sign in** button. Light and true-black dark appearances; the hero keeps the dark artwork gradient (light status bar) in both.
- The phone keyboard is a phone pad; **Next** moves to the password and **Go** submits. Content scrolls above the keyboard (iOS keyboard insets, Android `KeyboardAvoidingView`) and taps on controls work while the keyboard is open. Fields use `username` and `current-password` autofill so password managers pair them.
- `SignInForm` validates on submit: an Egyptian mobile number (the web's normalization: `+20`, `0020`, `20` or a leading `0`, spaces and punctuation, Arabic-Indic and Persian digits) and a non-empty password. Sign-in accepts any existing password; the new-password policy belongs to creation and recovery. Each error clears when its field changes, and focus moves to the first field to fix. Errors are announced on iOS and use live regions on Android.
- Failures: incorrect mobile number or password (clears the password and focuses it), unverified number, too many attempts, no connection, or a generic failure. The phone is kept. Repeated taps while signing in do nothing.
- **Unverified number** (`phone_not_confirmed`, an unfinished signup): a warning "Verify your mobile number to finish creating your account." with **Verify number**, which opens account creation with the number filled in. Proving the number there finishes the account: WhatsApp completion takes over an unconfirmed account that never signed in (server `replace`), and the code fallback re-sends the Supabase confirmation for it. Without a bound service the status shows with no action.
- **Forgot password?** and **New to Edra? Create account** render only when a registration service is bound (every configured build). A finished flow returns here with the number filled in and a notice (account created, or password updated).

## Authority and session

- `AuthAuthority.signIn(phone, password)` calls `signInWithPassword` inside the authority's mutation queue, so it never interleaves with a sign-out clearing an earlier session. Errors are classified by type and auth-server code (`classifySignInError`), never by message.
- Only ordinary password sessions count as a signed-in student. A session whose access token records an `otp`, `recovery` or `magiclink` method is refused (the database refuses them too, in `edra_auth.session_allowed`): sign-in clears it and fails, restore treats it as signed out (clearing it), and its identity events end ordinary account access. Recovery credentials never become ordinary access.
- `SessionController.signIn()` runs only from `signedOut`, one at a time. After a credential-clearing sign-out, the controller ignores observed identities (stale SDK events can't revive the signed-out account); an explicit sign-in is the only way back, and it lifts that fence. While it runs, observed identities are left to its result. The account is exposed through the transition queue with a new `AccountScope`; `signingIn` stays true until then, so the form stays up without a status flash.
- A sign-out during an in-flight sign-in cancels it: the authority clears the new session after storing it, and the form shows nothing.

## Account creation

`CreateAccount` route (`CreateAccountHost` → `CreateAccountScreen` over `CreateAccountFlow`), pushed above `Bootstrap`. Compact open-book hero with a round **Back** button.

1. **Create account**: First name, Last name, Mobile number (`+20` prefix), Password (lock icon, Show/Hide, `new-password` autofill), **Continue**, **Already have an account? Sign in**. Validation follows the web `signUpSchema`: trimmed names of 1–50 characters, the Egyptian number normalization, and the new-password policy (8–72 characters, never trimmed). The API receives `first_name` and `last_name`; the code fallback's Supabase metadata gets `First Last`. A `429 THROTTLED` start blocks another start until its `Retry-After` (≤60 s is shown as a cooldown, longer as too many attempts).
2. **Verify your number** (WhatsApp, the web's inbound-first signup): `startSignup` returns a challenge bound to this attempt by a claim secret. **Open WhatsApp** opens only a `https://wa.me/<digits>` link from the service; the student sends the prefilled message from the number being registered. The status is checked every 3 s while the screen is focused and the app is active, and once immediately when the app returns from WhatsApp; checks stop in the background. The screen shows **Waiting for your message…** with the time left, and **Can't reach Edra. Still waiting for your message.** after two failed checks (it keeps waiting).
   - `verified`: **Number verified. Creating your account…**; `completeSignup` with the in-memory password. The transport repeats a lost completion automatically (documented as safe); remaining failures (`unavailable`, `network`) offer **Try again** with the same completion. `invalid_request` (from a status check or the completion) ends the challenge like `not_found`: **Create a new link**, never an automatic or manual repeat. `weak_password` asks for another password (**Choose a password**) against the same verified challenge.
   - `completed` (status, or `SIGNUP_COMPLETED` from a repeated completion): an earlier completion with this claim created the account, so the flow signs in with the password still in memory.
   - `expired`, `locked`, `superseded`, `not_found` (status, or `410 VERIFICATION_ENDED` with `details.status`): the message, and **Create a new link** after the service's `retryAt`. Past expiry plus the 5-minute delivery grace the link expires locally without a request.
   - `already_registered`: **Sign in**. `conflict`: contact the academy, **Back**.
3. **Code fallback**: when the start answers `use_code`, `startCodeSignup` registers the unconfirmed account and the screen asks for the six-digit code (one input with one-time-code/SMS autofill drawn as six boxes; Arabic-Indic and Persian digits accepted; verifies on the sixth digit). **Resend code** after 60 s. Wrong and expired codes clear the code.
   - A code check without an answer (`network`, `unavailable`) is settled by an ordinary password sign-in: success finishes; `phoneNotConfirmed` ("Couldn't confirm the code. Try again.") or any other unknown keeps the code step, the code and the password, and claims no account.
   - After a confirmed code or a lost verification response, `invalidCredentials` opens sign-in and suggests the original password or recovery if an account already exists.
4. After the account exists the flow signs in through `SessionController.signIn` (an ordinary password session only) and returns to the root. If that sign-in doesn't finish, sign-in opens with the number and "Account created. Sign in to continue." (no notice when sign-in reports the number unconfirmed).

Back from a verification step returns to the form with the details kept and abandons the challenge or code; back while the account is being created does nothing. The iOS back swipe is enabled only on the form; Android hardware back steps through the flow first. The claim, password and code live only in the flow object and are cleared on back, completion and when the route closes; nothing is persisted, so an app restart while in WhatsApp starts over (an unclaimed verified challenge creates nothing). Repeated taps submit once; late results after back or close are ignored.

## Password recovery

`RecoverPassword` route (`RecoveryHost` → `RecoveryScreen` over `RecoveryFlow`):

1. **Reset password**: Mobile number, **Send code**. `requestRecoveryCode` must answer alike for unknown numbers.
2. **Recovery code**: the number, six code boxes, **Verify code**, **Resend code** after 60 s. `503 SERVICE_UNAVAILABLE` or no answer keeps the code for another **Verify code**. If the retry rejects the code, offer a new one immediately because verification may have consumed it. `429 THROTTLED` blocks another try until `Retry-After`.
3. **New password**: New password and Confirm new password (same policy; must match), **Update password**. Success signs out every session of the account, clears any local session, and returns to sign-in with "Password updated. Sign in with your new password." `502 SIGN_OUT_INCOMPLETE` (`password_changed: true`) also finishes, with the warning "Password updated. Other devices may stay signed in until they're signed out." A refused password (`WEAK_PASSWORD`, including the same password: "Choose a different, stronger password.") keeps the grant; `session_expired` (`401 RECOVERY_EXPIRED`, or the ticket's expiry passed locally) returns to the code step with resend allowed at once.
   - An update sent without an answer (`outcome_unknown`) shows "Couldn't confirm the update. Try again." and keeps the grant. The password fields lock so the retry (**Try again**) repeats the same password. If the first applied, the server revoked the ticket, and the flow returns to sign-in with the warning "Your password may have changed. Sign in with your new password, or reset it again." A `WEAK_PASSWORD` answer to the repeat proves the ticket unused and unlocks the fields.
   - `503 SERVICE_UNAVAILABLE`, `500 INTERNAL` or any other 5xx (except `SIGN_OUT_INCOMPLETE` with `password_changed: true`): the ticket is treated as used and forgotten, and the flow returns to sign-in with the same "may have changed" warning.
   - `429 THROTTLED` keeps the grant; another update waits for `Retry-After`, then sends the same ticket.

A verified code yields an opaque `RecoveryGrant` (a random handle and the expiry) held only in the flow. The `rcv1.` recovery ticket itself stays in the service's memory, is sent only to `/api/v1/auth/recovery/password`, is used at most once and is forgotten after success, expiry, `RECOVERY_EXPIRED` or cancellation. It is never stored, never given to the auth authority and never signs anyone in. Back from the code or password step, or closing the flow, forgets an unused grant (including one that arrives after cancellation), aborts requests in flight and clears the code and passwords. The app never calls `verifyOtp` for recovery.

## Shared behavior

- iOS announces form failures, notices and the first field to fix; Android uses the alert live regions. State colors always come with text. Status lines are read as one element.
- Route params carry nothing; the number and notice cross between sign-in and the flows through the in-memory `AuthHandoff` (`services.authHandoff`), taken once and cleared when sign-in closes.
- Neither flow touches `LinkIntake`; a pending invitation stays pending through creation, recovery and the resulting sign-in.
- Nothing is logged.

## Integration

`AppServices.registration` (`src/services.tsx`) is `ProductionRegistrationService` (`src/auth/productionRegistration.ts`) in every configured build. It implements `RegistrationService` (`src/auth/registration.ts`) over the student onboarding contract (`web/docs/api/student-onboarding.md` and `student-onboarding.openapi.yaml`, web commit `9b73e9a7`):

| Operation | Binding |
| --- | --- |
| `startSignup` | `POST /api/v1/student/signup/verifications` `{ phone, first_name, last_name }` → challenge (validated: UUID id, 43-character claim, `+201…` phone, `https://wa.me/…` link, times). `409 SIGNUP_USE_CODE` → `use_code`; `429 THROTTLED` → `cooldown`/`rate_limited` with `retryAfter`. Sent once |
| `readSignup` | `POST …/verifications/{id}/status` `{ claim }`. Retried on lost answers and 502–504 |
| `completeSignup` | `POST …/verifications/{id}/completion` `{ claim, password }` → `{ phone }`; `VERIFICATION_PENDING`, `ALREADY_REGISTERED`, `SIGNUP_CONFLICT`, `SIGNUP_COMPLETED`, `410 VERIFICATION_ENDED` (`details.status`), `WEAK_PASSWORD`. Retried on lost answers (documented as safe) |
| `startCodeSignup`, `resendSignupCode`, `verifySignupCode` | Supabase `signUp` (`channel: "sms"`, `full_name`), `resend`, `verifyOtp` on a fresh isolated client per call (`src/auth/transientAuth.ts`: no persistence, no refresh, in-memory storage under a random key, no URL detection). Any phone-code session is signed out (`scope: "local"`) at once and dropped with the client; the flow then signs in with the password through `SessionController.signIn` |
| `requestRecoveryCode` | Supabase `signInWithOtp` (`shouldCreateUser: false`) on an isolated client; `otp_disabled`/`user_not_found`/`signup_disabled` answer like success |
| `verifyRecoveryCode` | `POST /api/v1/auth/recovery/verification` `{ phone, code }` → `rcv1.` ticket kept in service memory; `INVALID_CODE`, `THROTTLED`, `SERVICE_UNAVAILABLE` (`unavailable`; the same code may be sent again). Sent once per tap |
| `completeRecovery` | `POST /api/v1/auth/recovery/password` `{ recovery_ticket, password }`; `SIGN_OUT_INCOMPLETE`, `RECOVERY_EXPIRED`, `WEAK_PASSWORD`, `THROTTLED` (ticket kept); other 5xx are `password_maybe_changed` (ticket forgotten); a lost answer is `outcome_unknown`. Sent once per tap |
| `discardRecovery` | Forgets the ticket locally (the API has no withdrawal; the ticket expires in ten minutes) |

Both Edra clients and the persistent and transient Supabase clients use `expo/fetch` through `src/api/nativeFetch.ts`. The native HTTP stack omits cookies and rejects redirects before following them. Configure the final HTTPS origins.

Registration and recovery API calls go through `PublicApiClient` (`src/api/publicClient.ts`, also `AppServices.publicApi`): `POST` JSON to the configured HTTPS origin, no `Authorization` header, `credentials: "omit"`, `redirect: "error"`, a request id, a 15 s timeout and caller cancellation. A followed redirect (`response.redirected`, a different final URL) or a 3xx is treated as a lost answer with an unknown outcome. 2xx bodies are validated per operation; error envelopes map by `code` and status, never by message, and `Retry-After` is read as seconds or an HTTP date. Only operations the contract marks as repeatable retry automatically (two retries with backoff; never 429). Results never contain request bodies. Supabase errors map by type, status and code. `src/api/invitationPreview.ts` binds the credential-free invitation preview on the same transport ([joining](joining.md#preview)).

Each flow aborts its in-flight requests on back, close and restart; WhatsApp status checks run only while the screen is focused and the app is active. Passwords, claims, codes and tickets stay in memory and out of logs, routes and storage.

## Integration points

- **Setup**: an authenticated account goes through [student setup](setup.md) (`SetupHost`), then [joining](joining.md) (`JoiningRoot`, routed by `postSetupDestination`).
- **Joining**: `LinkIntake` keeps the pending invitation through sign-in, account creation, recovery and sign-out; signed out, the root shows its preview before sign-in, and joining resolves it for whichever account is established.

## Verification

`npm test` covers the form, phone normalization, error classification, session acceptance and the controller's sign-in transitions (`src/auth/session.test.ts`, `src/auth/signIn.test.ts`, `src/auth/phone.test.ts`, `src/features/auth/signInForm.test.ts`), and the creation and recovery controllers with a manual clock and scripted service: polling, background pause and resume, offline checks, local expiry, every challenge and completion outcome, retry, new links after `retryAt`, password refusal, code fallback and cooldowns, grant withdrawal, cancellation, late results and secret clearing (`src/features/registration/*.test.ts`).

`src/api/publicClient.test.ts` and `src/auth/productionRegistration.test.ts` are contract tests against a scripted API that answers with the documented status codes, envelopes and `Retry-After` headers: request bodies and headers (no credentials), redirects, retries and cancellation, every signup and recovery outcome, ticket confinement and single use, expiry, unknown outcomes, isolated code clients and Supabase error classification.

In development, **Sign-in preview** exercises the screen without a backend: any valid number with password `preview-success`, `preview-offline`, `preview-limited`, `preview-error` or `preview-unverified`; any other password is rejected as incorrect. Its links open **Create account preview** and **Recovery preview** (also in the developer menu), the production screens over `PreviewRegistrationService` (`src/dev/previewRegistration.ts`), which never contacts a service or stores a session:

- Signup by the number's last four digits: `0000` code fallback, `1111` wait before a new link, `2222` too many attempts, `3333` no connection, `4444` locked, `5555` first link expires, `6666` already registered, `7777` refused, `8888` creation fails once, `9999` two failed checks; any other number verifies after **Open WhatsApp** (the preview never opens the link). **Expire link (preview)** expires open links. Password `preview-weak` is refused.
- Codes: `246810` is accepted, `000000` has expired, anything else is incorrect.
- Recovery by last four digits: `1111` not delivered, `2222` too many attempts, `3333` no connection. New password `preview-weak`, `preview-expire` (recovery expired), `preview-others` (other devices stay signed in) or `preview-unknown` (the answer is lost; repeating reports that the password may have changed).

`export:verify` fails if a production bundle contains any preview password, scenario, token or label, and requires the sign-in, creation and recovery copy and the onboarding API paths in both platform bundles. **Production flow** uses the configured Supabase project and API origin. Keyboard placement, autofill (including one-time codes), WhatsApp hand-off and return, VoiceOver/TalkBack, large text, both appearances and real sign-in, creation and recovery need device and backend verification. The onboarding routes are source-only on the web side (no environment verified); WhatsApp signup needs the inbound verification migration and webhook, and the code fallback needs the deployed `student-onboarding` function.
