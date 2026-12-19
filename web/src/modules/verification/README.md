# Inbound WhatsApp verification

A person proves they control a WhatsApp number by sending Edra a short-lived, single-use challenge from that number. The browser opens a `wa.me` click-to-chat link to Edra's verification number with the message prefilled; nothing is sent by Edra, so no outbound authentication template is involved. Setup and operations: [WhatsApp verification](../../../docs/technical/whatsapp-verification.md).

## Purposes

- **Signup (inbound-first).** The ordinary signup form (`/auth/signup`) first calls `startSignupVerification({ phone, fullName })`. When inbound signup is enabled (`signupMode()`), no Auth account is created and Supabase `signUp` (and its Send SMS Hook) is never called: the server opens a challenge bound to this attempt by a fresh 32-byte claim secret and returns the `wa.me` link. The browser keeps the claim and the chosen password in memory only and shows `/auth/verify?mode=signup` with the WhatsApp step. Only the claim holder can read the status (`readSignupVerification`). When the message arrives from exactly that number, the challenge is verified and every other open or unused registration for the phone is superseded. The browser then calls `completeSignupVerification({ id, claim, password })`: the database claims the challenge once under a per-phone lock, and the server creates the Auth account with `phone_confirm` and the claim holder's password through the Auth admin API, then the browser signs in with that password. When inbound signup is not enabled the start answers `use_code` and the form uses the legacy outbound-code `signUp` unchanged.
- **Parent phone (student setup).** On `/onboarding/student`, a signed-in student with a confirmed account phone enters the parent number and shares the link (Share or Copy). `startParentVerification(phone)` binds the challenge to the caller (cookie authority; recovery-only phone-code sessions are refused) and that number. When the parent sends it from exactly that number, only that student's `student_profiles` parent contact is set, and only while setup is unfinished; setup can then be completed without any outbound send. `cancelParentVerification` withdraws the link; a new link supersedes the previous one. The outbound code flow remains beside it and is not required.

## Native clients

`v1.ts` exposes the same services to the native student app (contract: [student onboarding OpenAPI](../../../docs/api/student-onboarding.openapi.yaml)). Signup start, status and completion are public and reject any credentials; the claim travels in the body, never the URL. Parent links use `startParentVerificationFor`/`readParentVerificationFor`/`cancelParentVerificationFor` with the user of a verified ordinary bearer session; staff accounts are refused.

## Account ownership rules

- Proof of the phone is bound to one registration attempt (its claim), not to the phone's Auth account. Verification alone never creates, confirms or changes an account, so one person's message cannot activate another person's account or password.
- Starting a signup does not look at existing accounts (no enumeration before proof) and never supersedes, cools down or locks another requester's challenge for the same phone. Limits are per requester (hash of the client address: 15 s cooldown, ten per hour) plus a coarse thirty per hour per phone.
- Completion (`claim_signup_whatsapp_verification`) is single use and only within 30 minutes of verification. A confirmed account for the phone is never touched (`already_registered`). An unconfirmed account that never signed in and has no email — an abandoned code signup or a pre-registration by someone who never proved the phone — is taken over: its sessions and refresh tokens are revoked and its profile name replaced in the claim transaction, and its password and metadata are replaced by the claim holder's. Any other unconfirmed account is refused (`conflict`). If the Auth write fails the claim is released for a retry.
- Residual risk: whoever sends the message from the phone decides which registration it proves. A person tricked into sending someone else's prefilled message (social engineering) proves that other registration; the message text names the purpose ("Create my Edra account with this number").

## Rules (database: `20261219120000_whatsapp_inbound_verification.sql`)

- Tokens: `EDRA-A-…` (signup) and `EDRA-P-…` (parent), 12 characters from a 32-symbol alphabet (60 bits). The letter binds the purpose; the database matches hash and purpose together. Only SHA-256 hashes of tokens, claims and requester addresses are stored.
- Ten-minute expiry. A message sent before expiry is accepted for five more minutes while Meta retries delivery.
- Parent links: 30-second cooldown and five per hour per student.
- A message carrying the challenge from another number counts an attempt; five lock the challenge. Ten unsuccessful messages from one sender in an hour are refused.
- Consumption is atomic (`consume_whatsapp_verification`): the provider message id is recorded once with its outcome, so a redelivered webhook returns the first result without side effects, and a second message cannot reuse a consumed challenge.
- All functions are `service_role` only; tables have RLS with no client policies.

## Webhook

`/api/webhooks/whatsapp` (`src/lib/messaging/webhook.server.ts`) verifies GET subscriptions with `WHATSAPP_WEBHOOK_VERIFY_TOKEN` and POST signatures with `WHATSAPP_APP_SECRET` only, independent of parent-message dispatch configuration. Each signed payload goes to two independent, idempotent consumers: parent-message statuses (`family/dispatch.server.ts`) and inbound verification (`consumeInboundVerifications`). Inbound text is considered only when `metadata.phone_number_id` equals `WHATSAPP_VERIFICATION_PHONE_NUMBER_ID` and the body contains a challenge token; everything else is ignored. A failed write in either consumer answers 500 so Meta redelivers. No reply is sent and nothing is logged.

## Tests

- `npx vitest run src/modules/verification src/lib/messaging`: token format/parsing/purpose, hashing, link building, signup mode selection and code fallback, hash-only signup start, claim-gated status, completion (create, takeover of only the database-named account, refusals without Auth writes, password never sent to the database, release on failure), parent authority checks, receiving-number filtering, webhook signature/GET handshake/independent consumers.
- `supabase/tests/whatsapp_verification.sql` (disposable GitHub Actions database only, via `npm run test:db`): grants; signup without an account before proof, no cross-requester supersession, proof superseding the attacker's registration, single-use claim and release, takeover with session revocation, confirmed and signed-in accounts untouched, verification window, requester limit; parent limits, binding, sender/expiry/lock, bound parent update, cancellation, supersession and idempotent redelivery.
