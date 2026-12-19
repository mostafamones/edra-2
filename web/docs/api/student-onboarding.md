# Student onboarding for native clients

How the native student app signs in, registers, recovers a password, finishes student setup and joins an academy. Exact request and response schemas are in the [student onboarding OpenAPI](student-onboarding.openapi.yaml). Product rules: [student enrollment](../product/domains/student-enrollment.md) and [account settings](../product/domains/account-settings.md). Source contract only; see [Deployment and gaps](#deployment-and-gaps).

## Transport and credentials

- Base URL: the student origin (`EDRA_LEARN_ORIGIN`; locally `http://learn.edra.localhost:3000`). Native requests need no CORS and send no cookies.
- Two kinds of Edra API call:
  - **Credential-free** (signup, recovery, invitation preview): send no `Authorization` header and no cookies, whether or not the app is signed in. Any credential answers `400 UNEXPECTED_CREDENTIALS`.
  - **Student** (everything else): `Authorization: Bearer <access token>` of an ordinary phone + password Supabase session. Bearer plus a browser auth cookie answers `400 AMBIGUOUS_AUTHENTICATION`. Staff accounts answer `403 STUDENT_ACCOUNT_REQUIRED`.
- `401 UNAUTHENTICATED` means the token is missing, invalid, expired, revoked or a recovery (phone-code) session. Refresh once through Supabase Auth; if that fails, sign in again and restore the destination.
- Errors are `{ "error": { "code", "message", "request_id", "details"? } }`. Branch on `code`, never on `message`. Every response is `Cache-Control: no-store`.
- Onboarding endpoints take no `Idempotency-Key`. Each section below states which repeats are safe.
- Keep the Supabase session in the app's existing secure storage (iOS Keychain, Android Keystore-backed storage). A pending invitation (the link or `{ kind, token }`) may survive an app restart only in that same secure storage, never in preferences, files or URLs. Keep the signup `claim`, the `recovery_ticket`, passwords and WhatsApp links in memory only. Keep all of them, phone numbers and codes out of logs, analytics and crash reports.

## Sign-in (Supabase directly)

Ordinary sign-in uses Supabase Auth from the app with the project URL and publishable key:

```
supabase.auth.signInWithPassword({ phone: "+201XXXXXXXXX", password })
```

Normalize the phone to `+201[0125]XXXXXXXX`. Use the returned access token as the bearer for `/api/v1`, let the SDK refresh it, and call `supabase.auth.signOut()` on sign-out, then clear all account-scoped data. `GET /api/v1/me` returns the account's display name and picture. Never use a session created by `verifyOtp` for anything: Edra rejects phone-code sessions everywhere.

## Registration

1. Collect first name, last name, Egyptian phone and password (at least 8 characters).
2. `POST /api/v1/student/signup/verifications` with `{ phone, first_name, last_name }`.
   - `201`: open `link` (wa.me) so the student sends the prefilled message from that phone. Keep `id` and `claim` in memory with the password.
   - `409 SIGNUP_USE_CODE`: WhatsApp-message signup is off. Use the [code fallback](#code-fallback-signup).
   - `429 THROTTLED`: wait `Retry-After` seconds.
3. Poll `POST .../verifications/{id}/status` with `{ claim }` every 2–3 seconds while the app is foregrounded, until `verified` or `expires_at`. `expired`, `locked` or `superseded` means start again; `completed` means a previous completion succeeded.
4. `POST .../verifications/{id}/completion` with `{ claim, password }`. `200 { phone }` means the account exists with a confirmed phone.
5. Sign in with `signInWithPassword` using the same phone and password. The response does not contain a session.

Completion retries: after a timeout, repeat the same completion. `409 SIGNUP_COMPLETED` means the account was created: sign in. `409 ALREADY_REGISTERED` means the phone already has an account: offer sign-in and recovery. `409 SIGNUP_CONFLICT` needs academy help. `422 WEAK_PASSWORD` lets the student choose another password and retry with the same claim. `409 VERIFICATION_PENDING` means the message has not arrived.

### Code fallback (signup)

When the server answers `SIGNUP_USE_CODE`, use the existing Supabase flow:

1. `supabase.auth.signUp({ phone, password, options: { channel: "sms", data: { full_name: "<first> <last>" } } })`. The code is delivered over WhatsApp by Edra's Auth hook.
2. `supabase.auth.verifyOtp({ phone, token: code, type: "sms" })`. Resend with `supabase.auth.resend({ phone, type: "sms" })`.
3. Immediately `supabase.auth.signOut({ scope: "local" })` to discard the phone-code session, then `signInWithPassword` with the phone and password. If that fails, send the student to sign in.

## Password recovery

Recovery is separate from ordinary sessions and never yields application access.

1. Request a code with Supabase: `supabase.auth.signInWithOtp({ phone, options: { channel: "sms", shouldCreateUser: false } })`. Do not call `verifyOtp` in the app.
2. `POST /api/v1/auth/recovery/verification` with `{ phone, code }`. `200` returns an opaque `recovery_ticket` (prefix `rcv1.`) and `expires_at` (ten minutes). A newer ticket for the same account replaces an unused older one.
   - `422 INVALID_CODE`: let the student retry or request a new code.
   - `429 THROTTLED`: wait `Retry-After` seconds. The 15-minute limits allow five attempts per phone and twenty per requester. Attempts from other networks count toward the same phone limit and can temporarily prevent recovery.
   - `503 SERVICE_UNAVAILABLE`: retry while the code is valid. Verification may already have consumed the code before the service became unavailable. If the retry returns `INVALID_CODE`, request a new code.
3. `POST /api/v1/auth/recovery/password` with `{ recovery_ticket, password }`. A ticket changes the password at most once. Send one request at a time and wait for its answer.
   - `200`: the password changed and every session of the account, including this device's ordinary session, was revoked. Clear local account data and sign in with the new password.
   - `422 WEAK_PASSWORD`: the password is too weak or matches the current one. Choose another; the ticket stays valid until it expires.
   - `429 THROTTLED`: wait `Retry-After` seconds, then retry with the same ticket.
   - `401 RECOVERY_EXPIRED`: expired, forged, replaced or already used, including by a concurrent request. The server checks this before the password. Request a new code.
   - `502 SIGN_OUT_INCOMPLETE` with `details.password_changed: true`: the password changed but other sessions may remain. The ticket is used. Sign in and sign out everywhere.
   - `503 SERVICE_UNAVAILABLE` or `500 INTERNAL`: the password may or may not have changed; treat the ticket as used. Try signing in with the new password; if that fails, request a new code.

The ticket is encrypted by the server, is not a JWT and is accepted nowhere else. Discard it after use or expiry.

## Student setup

`GET /api/v1/student/setup` after every sign-in. Route by `next_step`:

| `next_step` | Screen |
| --- | --- |
| `parent` | Verify the parent contact. Offer the methods in `parent_methods` (WhatsApp link first when present). |
| `level` | Choose Preparatory or Secondary, then First, Second or Third, from `levels`. |
| `join` | Setup complete, no academy: Scan QR code, Paste invite link, Skip for now (empty Home). With a pending invitation, go to [joining](#joining-an-academy). |
| `done` | At least one connected academy. Open Home; a pending invitation still goes to joining. |

Verified steps are reused: a verified parent is never asked again and the level is fixed once set. Later contact changes belong to account settings.

### Parent by WhatsApp link

1. `POST /api/v1/student/setup/parent-verifications` with `{ phone }`. Share `link` with the parent (system share sheet or copy). The parent must send it from exactly that number.
2. Poll `GET /api/v1/student/setup/parent-verifications/current` (or `GET /api/v1/student/setup`) until `status: verified`. `expired`, `locked` or `superseded` means open a new link; the link itself is never returned again.
3. To change the number, `DELETE /api/v1/student/setup/parent-verifications/{id}` and open a new link.

`409 PARENT_LINK_UNAVAILABLE` means use codes. `422 SAME_PHONE`: the parent number must differ from the login number. `409 SETUP_COMPLETE`: reload setup.

### Parent by code (fallback)

1. `POST /api/v1/student/setup/parent-codes` with `{ phone }`. `201` returns the challenge `id`, `expires_at` and `retry_at`.
2. `POST /api/v1/student/setup/parent-codes/{id}/verification` with `{ code }`. `422 INVALID_CODE` with `details.reason: incorrect` allows another try; `expired`, `locked` or `used` means send a new code after `retry_at`.
3. `GET /api/v1/student/setup/parent-codes/current` restores an interrupted step. `DELETE .../parent-codes/{id}` cancels it.

Delivery errors: `502 DELIVERY_FAILED` (retry later), `422 UNSUPPORTED_RECIPIENT`, `503 SERVICE_UNAVAILABLE`.

### Level

`PUT /api/v1/student/setup/level` with `{ level_id }` chooses the account's own level. This is the only request that accepts a `level_id`. Repeating the same level is safe. `409 PROFILE_INCOMPLETE` means the parent is not verified yet, or a different level is already set.

## Joining an academy

A code on a student ID identifies a student for academy workflows; it never authenticates or enrolls. Only invite and booking links do.

### Recognize the invitation

Accept a scanned QR value or pasted text and send it as `{ "link": "<url>" }`; the server accepts only `/invite/student/{token}` and `/invite/booking/{token}[/join]` on the student origin and never fetches the URL. Do not open or fetch scanned URLs yourself, and never join on scan. When camera permission is denied, offer paste.

- Preview, signed in or out: `POST /api/v1/student/invitations/preview` without credentials returns the academy `name`, artwork ids (`icon`, `banner_artwork`, `banner_color`) and the open year `start_year`, so either screen can show the academy and year before resolution. A signed-in app also omits its bearer here. `404 INVITATION_INVALID` means offer another invitation. Keep the pending invitation through sign-in, registration and setup, in memory or in secure storage as described in [Transport and credentials](#transport-and-credentials).
- Resolution, signed in: `POST /api/v1/student/invitations/resolution` with the same reference and the bearer returns a `JoinState`. It never links and may be repeated.

### Join states

| `result` | Next action |
| --- | --- |
| `existing` | Explicit connection: show the academy, record `student.full_name`, `student_code` when present, level, track and group, then confirm with `intent: connect`. |
| `enroll` | Keep the account level. Ask for a track only when `programs` has several tracks; show compatible `groups` with schedule `slots`, `full` and `seats_left`; offer no group only when `group_optional`. `returning: true` keeps the previous participation type. Confirm with `intent: enroll`. |
| `connected` | Already connected: open that academy. |
| `staff_help`, `level_unavailable`, `closed`, `unavailable` | Exit safely with staff contact guidance. Nothing was created; never offer a way around it. |
| `form` | A first-time student with a booking link registers through the public booking form (`{student origin}/invite/booking/{token}`), not in the app. |
| `group_full`, `invalid_choice`, `changed` | Resolve again and keep the chosen level and track; let the student pick again. |
| `invalid` | Offer another invitation. |
| `setup_required`, `unverified` | Return to setup. |

### Confirm

`POST /api/v1/student/invitations/completion` with the reference plus:

- `{ "intent": "connect", "confirmation": <from existing> }` for `existing`, or
- `{ "intent": "enroll", "confirmation": <from enroll>, "track_id": <uuid|null>, "group_id": <uuid|null> }` for `enroll`.

Send the opaque `confirmation` from the reviewed resolution unchanged. The database checks the intent and confirmation inside the completion transaction. A mismatch returns `409 ENTRY_CHANGED` without saving anything. Show the fresh resolution from `details.state` and ask again with its new `confirmation`. The matched record stays locked through completion. A group or track name or the academy’s code visibility setting can still change concurrently. `200` returns the outcome: only `result: connected` is success. The database also rechecks the link, account, availability, capacity and conflicts.

Retries: a lost response or repeated tap is safe. Repeat the same completion; once joined it answers `connected` without another record, whatever confirmation it carries. Never assume success or failure from a timeout.

### Handoff

On `connected`, select `academy.id` as the current academy and play the welcome transition only now (a short static welcome under reduced motion). `GET /api/v1/student/academies` lists connected academies for the selector; `GET /api/v1/student/academies/{academyId}` returns `access` (`active`, `not_started` for registered before teaching starts, `suspended`, `no_current_year`) and the current-year record. Clear the pending invitation after `connected` or `invalid`; keep it for retryable states.

## Security rules

- Identity always comes from the bearer session. No endpoint accepts user, record, profile or student ids from the client, and `level_id` is accepted only to choose the account's level; unknown fields answer `400 INVALID_REQUEST`. The completion `confirmation` is not an identifier or a credential.
- Recovery and signup secrets (`claim`, `recovery_ticket`) are single-purpose. A recovery ticket changes a password at most once. A recovery session never becomes an ordinary session.
- Parent links and codes are bound to the signed-in account; another account's ids change nothing.
- Connection is not entitlement: learning access, suspension and year start are decided per academy by later APIs.

## Deployment and gaps

- Source support only. Code fallback and level selection require the deployed `student-onboarding` Supabase function; WhatsApp-message signup and parent links require migration `20261219120000` plus the WhatsApp webhook and verification number. No environment has been verified for these routes.
- Native recovery requires migration `20261226120000` (single-use tickets and verification limits). The per-network limit uses Cloudflare's `CF-Connecting-IP`; without it, as in local development, all requests share one network bucket. The web portal's cookie recovery flow does not use these limits or the ticket ledger.
- Reviewed completion requires migration `20261225130000`. The web portal's cookie flow keeps its unreviewed completion (`complete_student_invite`/`complete_student_booking_entry`), which a signed-in account can still call directly through Supabase; it never accepts client record or level ids either.
- `GET /api/v1/student/academies*` cover the post-join handoff only. Home, ID, units and records need their own student contracts.
- The signed-out preview has no request throttle; invitation tokens carry 256 bits.
