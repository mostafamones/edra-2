# Edra Student sign-in

Phone and password sign-in over the [session infrastructure](infrastructure.md#session-and-secure-storage). Account creation, password recovery and student setup are later milestones; their integration points are listed below.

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
- Failures: incorrect mobile number or password (clears the password and focuses it), too many attempts, no connection, or a generic failure. The phone is kept. Repeated taps while signing in do nothing.

## Authority and session

- `AuthAuthority.signIn(phone, password)` calls `signInWithPassword` inside the authority's mutation queue, so it never interleaves with a sign-out clearing an earlier session. Errors are classified by type and auth-server code (`classifySignInError`), never by message.
- Only ordinary password sessions count as a signed-in student. A session whose access token records an `otp`, `recovery` or `magiclink` method is refused (the database refuses them too, in `edra_auth.session_allowed`): sign-in clears it and fails, restore treats it as signed out (clearing it), and its identity events end ordinary account access. Recovery credentials never become ordinary access.
- `SessionController.signIn()` runs only from `signedOut`, one at a time. After a credential-clearing sign-out, the controller ignores observed identities (stale SDK events can't revive the signed-out account); an explicit sign-in is the only way back, and it lifts that fence. While it runs, observed identities are left to its result. The account is exposed through the transition queue with a new `AccountScope`; `signingIn` stays true until then, so the form stays up without a status flash.
- A sign-out during an in-flight sign-in cancels it: the authority clears the new session after storing it, and the form shows nothing.

## Integration points

- **Milestone 05 (creation and recovery)**: `SignInScreen` accepts `onCreateAccount` and `onForgotPassword`. Their links (**New to Edra? Create account**, **Forgot password?**) render only when a flow is passed; production passes none until those screens exist. Push the flows above `Bootstrap`. Recovery must keep using a separate, non-persisted client or the trusted service, never the student session store. Reuse `normalizeEgyptianPhone` and the `SIGN_IN_MESSAGES` tone.
- **Milestone 06 (setup)**: add a setup state to `rootContent` between `authenticated` and the landing, driven by the student's setup status from the trusted API. Replace `SignedInScreen` with setup and then Home.
- **Joining**: `LinkIntake` keeps the pending invitation through sign-in and sign-out; resolve it for whichever account is established.

## Verification

`npm test` covers the form, phone normalization, error classification, session acceptance and the controller's sign-in transitions (`src/auth/session.test.ts`, `src/auth/signIn.test.ts`, `src/auth/phone.test.ts`, `src/features/auth/signInForm.test.ts`). In development, **Sign-in preview** exercises the screen without a backend: any valid number with password `preview-success`, `preview-offline`, `preview-limited` or `preview-error`; any other password is rejected as incorrect. **Production flow** uses the configured Supabase project. Keyboard placement, autofill, VoiceOver/TalkBack, large text, both appearances and real sign-in against Supabase need device verification.
