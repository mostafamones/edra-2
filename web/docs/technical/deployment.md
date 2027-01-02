# Deployment

This guide describes the current setup sequence. It does not assert that production, cloud migrations or provider delivery have been verified.

## Workers target

The Vite configuration uses the official Cloudflare Vite plugin and `web/wrangler.jsonc` targets Workers. Build with `npm run build`; consult the [Cloudflare TanStack Start guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/) and Wrangler configuration for deployment. Local production-build and actual `workerd` checks passed on 2026-11-02, including SSR, host/API/RPC transport, CSRF/cookies, image codecs and provider dependencies. Anonymous public-page comparisons and local browser smoke/UI-fixture checks have also passed; see [migration verification](framework-migration.md). These do not establish authenticated CI parity, deployed runtime quotas, production deployment, DNS or controlled before/after performance measurements. The check records stay in the uncommitted migration evidence of the migration checkout; repeat these checks on the commit being released.

The production build excludes `.dev.vars*` and `.env*` output files; the final build guard removes any such copied or stale files and fails the build. Local `vite dev` continues to load the ignored development environment normally. `vite preview` uses the built output and therefore does not inherit local secret files: supply any needed preview bindings separately in the generated `dist/server/.dev.vars` **after** building, and remove it before packaging or rebuilding. Do not publish or archive that file. Cloudflare documents that this file is used for preview and is not uploaded with the Worker; configure production secrets in Cloudflare instead. `CLOUDFLARE_INCLUDE_PROCESS_ENV=true` can include the process environment in local variables and must not be used to package secrets. See [Cloudflare Vite secrets](https://developers.cloudflare.com/workers/vite-plugin/reference/secrets/) and [local environment variables](https://developers.cloudflare.com/workers/configuration/environment-variables/).

## Single-cutover handoff (not run)

After an authorized push, require passing `CI / web`, `e2e`, `ui`, `database`, `edge`, and `attendance-e2e`; also complete the two independent attendance passes and deliberately failing control described in [engineering verification](../engineering.md#authenticated-attendance-integration). These hosted gates remain outstanding on the changed tree. Avatar scan/color compatibility fixes have local differential and workerd evidence; real authenticated workflows and deployed CPU/memory/startup remain unverified. Deployment and worktree folder renaming are outside the final integration task. Signed-out browser checks have run locally; they do not establish authenticated workflow parity. The generated `src/routeTree.gen.ts` must be tracked in the commit for the CI gate.

Measure the final Worker upload size before release. On 2026-11-02, `npx wrangler deploy --dry-run` used the generated `dist/server/wrangler.json` and reported 19,145.30 KiB total / 4,754.41 KiB gzip, then exited without deployment. Cloudflare’s [current limits](https://developers.cloudflare.com/workers/platform/limits/#worker-size), updated 2026-10-29, allow 64 MiB uncompressed on Free and Paid and impose no compressed-size cap. That historical measurement predates the final candidate; it does not establish the final artifact size or deployed resource compliance. Earlier migration notes citing 3/10 MB compressed limits are obsolete. Cloudflare lists CPU at 10 ms on Free and 30 s by default on Paid (configurable up to 5 minutes), 128 MB memory and 1 s startup. Validate these quotas on the actual target account; local workerd tests do not enforce deployed quotas. No plan change or spending is authorized by the migration. Performance, production HTTPS, cookie behavior, hosted integrations and DNS remain unverified.

Build with the final six `VITE_` public values from `.env.example` and matching server origins. The build guard described above strips the plugin's `dist/server/.dev.vars` output; still use a clean release environment. Client assets and server output are separate; run `npm run check:client-secrets` against the release build.

Configure Worker secrets as needed for enabled flows using `npx wrangler secret put NAME` from `web/`: `SUPABASE_SERVICE_ROLE_KEY`, `STAFF_INVITE_LINK_KEY`, `BUNNY_STREAM_API_KEY`, `BUNNY_STREAM_TOKEN_KEY`, and `BUNNY_STREAM_READONLY_API_KEY`, with `BUNNY_STREAM_LIBRARY_ID` and `BUNNY_STREAM_CDN_HOSTNAME` as plain variables. Set `EDRA_MARKETING_ORIGIN`, `EDRA_APP_ORIGIN`, `EDRA_LEARN_ORIGIN`, and optional `EDRA_API_ALLOWED_ORIGINS` with `wrangler secret put` or a `vars` entry in the Wrangler configuration; `wrangler deploy` removes dashboard-only plain variables unless `keep_vars` is set. Supabase Edge Function secrets are configured separately, as described below. Supply secret values privately; do not commit them. The Worker's Cron Triggers (`triggers.crons` in `wrangler.jsonc`) run `src/server.ts` `scheduled`: every 15 minutes it deletes removed concern media from Storage; every minute it dispatches due concern browser push, generates due student notifications, runs scheduled announcements, and dispatches Edra Student and staff app native push. All scheduled work needs `SUPABASE_SERVICE_ROLE_KEY` and otherwise does nothing. Browser push additionally needs `WEB_PUSH_VAPID_PUBLIC_KEY` (65-byte uncompressed P-256 public key, base64url), `WEB_PUSH_VAPID_PRIVATE_KEY` (its 32-byte private scalar, base64url, secret) and `WEB_PUSH_SUBJECT` (`mailto:` or `https:` operator contact). Generate one key pair per environment privately; without all three the browser shows push as unavailable, in-app notifications still work, and no push is sent. Rotating the key pair invalidates existing subscriptions (browsers re-subscribe through the switch). The same every-minute trigger dispatches parent WhatsApp updates: from Edra's sender when `WHATSAPP_PARENT_MODE` (`test` or `live`) and the parent sender and webhook secrets listed in the [family module](../../src/modules/family/README.md#configuration-and-release-gate) are all set (otherwise Edra-sender updates stay queued), and from academies' own connected accounts, whose credentials are Supabase Vault secrets. The 15-minute trigger also re-checks connected academy accounts. Subscribe Edra's Meta app `messages` webhook to `https://<staff host>/api/webhooks/whatsapp`; academies subscribe their own app to the per-academy URL shown on Parent notifications.

### Edra Student native push (APNs & FCM HTTP v1)

The Worker cron (`src/server.ts`) and post-command `afterResponse` hooks invoke `runStudentNotificationDispatch()`, which builds its sender automatically from server-only environment bindings (`createStudentPushSenderFromEnv()`). Neither provider is required to deploy; each platform is enabled independently:

- **iOS (APNs token-based HTTP/2, ES256 via WebCrypto):**
  - `STUDENT_PUSH_APNS_TEAM_ID` (secret or var): 10-character Apple Developer Team ID.
  - `STUDENT_PUSH_APNS_KEY_ID` (secret or var): 10-character APNs Auth Key ID.
  - `STUDENT_PUSH_APNS_PRIVATE_KEY` (secret via `wrangler secret put`): PKCS#8 P-256 `.p8` private key as raw PEM, `\n`-escaped single-line PEM, or base64-encoded PEM.
  - `STUDENT_PUSH_APNS_BUNDLE_ID` (optional var): defaults to `com.mostafamones.edra.student`.
  - `STUDENT_PUSH_APNS_ENV` (optional var): `production` (default, `https://api.push.apple.com`) or `sandbox` (`https://api.sandbox.push.apple.com`). Any other value disables APNs (fail closed).
- **Android (FCM HTTP v1, RS256 service-account JWT → OAuth2 via WebCrypto):**
  - `STUDENT_PUSH_FCM_PROJECT_ID` (secret or var): Firebase/GCP project ID.
  - `STUDENT_PUSH_FCM_CLIENT_EMAIL` (secret or var): Firebase service-account client email with FCM send permission.
  - `STUDENT_PUSH_FCM_PRIVATE_KEY` (secret via `wrangler secret put`): PKCS#8 RSA service-account private key as raw PEM, `\n`-escaped single-line PEM, or base64-encoded PEM.
  - Android messages target notification channel `edra-student-default` (matching `mobile/student/app.config.ts`).

If neither provider is configured, dispatch returns immediately with no database RPCs or external requests. If only one provider is configured, `claim_student_notification_deliveries(p_limit, p_providers)` claims only that provider's deliveries; queued rows for unconfigured providers remain `pending` without losing attempts or being marked `skipped`. Invalid/unregistered tokens (`410` or `400 BadDeviceToken`/`Unregistered` from APNs; `UNREGISTERED`, token-specific `404 NOT_FOUND`, or token-specific `400 INVALID_ARGUMENT` from FCM) delete the device row and cascade its pending deliveries. Provider tokens are cached in memory per Worker isolate (APNs JWTs for 45 minutes; FCM OAuth2 tokens until 60 seconds before expiry, deduplicating concurrent refreshes) and cleared on matching `403 ExpiredProviderToken`/`InvalidProviderToken` (APNs) or `401` (FCM). Do not prefix any of these variables with `VITE_`; `npm run check:client-secrets` scans `dist/client` for their names and PEM/JWT material.

### Staff app native push (concern notifications)

`runNotificationDispatch()` (the same post-command `afterResponse` hook and every-minute cron as browser push) also runs `runStaffNotificationDispatch()`, which claims `claim_staff_notification_deliveries` and sends through the same APNs/FCM transport (`createStaffPushSenderFromEnv()`). It reuses the student credentials above, since both apps share the Apple team and Firebase project:

- APNs: `STUDENT_PUSH_APNS_TEAM_ID`, `STUDENT_PUSH_APNS_KEY_ID`, `STUDENT_PUSH_APNS_PRIVATE_KEY`, plus
  - `STAFF_PUSH_APNS_BUNDLE_ID` (optional var): APNs topic, defaults to `com.mostafamones.edra`. The key must be allowed for that bundle id.
  - `STAFF_PUSH_APNS_ENV` (optional var): `production` (default) or `sandbox` (development builds). Any other value disables staff APNs (fail closed); it is independent of `STUDENT_PUSH_APNS_ENV`.
- FCM: `STUDENT_PUSH_FCM_PROJECT_ID`, `STUDENT_PUSH_FCM_CLIENT_EMAIL`, `STUDENT_PUSH_FCM_PRIVATE_KEY`. The Android app `com.mostafamones.edra` must be registered in that Firebase project. Messages target channel `edra-staff-default`.

Unconfigured providers send nothing and leave their deliveries pending until they expire (1 hour). Payload and rules: [Staff Account API](../api/staff-account.md#staff-native-push).

Once all gates pass and deployment is authorized, from `web/` run `npm run build`, `npm run check:client-secrets`, and `npx wrangler deploy`. `web/wrangler.jsonc` declares no routes or custom domains, so this upload does not take traffic. The gateway answers `421` on the `workers.dev` hostname because it is not a canonical host, so that URL proves the upload only, not application behavior. Application checks need the canonical hosts bound to the Worker. Record existing DNS targets and the previous deployment first; cut over all hosts together, then smoke-test host routing, login, shared cookies, staff/student redirects, authenticated attendance persistence and tenant denial with controlled accounts. If checks fail, restore the recorded DNS targets and previous deployment using the provider's rollback procedure, then verify the restored hosts. None of these operations or checks has been performed here.

## 1. Select the target and configure origins

Confirm the owned marketing/staff/student domains and the intended cloud Supabase project. Bind the exact hosts to the web deployment. Set matching public/server origins and the trusted cookie domain described in [routing](routing.md). Set public Supabase URL/publishable key from .env.example; keep service-role, provider and invitation-encryption keys server-side. Production ignores the development-only EDRA_DEV_TUNNEL_HOST alias; leave it unset there and serve every public host through its canonical HTTPS origin.

Configure only the authentication flows actually enabled. Existing phone/password, OTP and recovery flows do not require invented OAuth callbacks. If a redirect-based flow is enabled later, verify its exact URL allowlist at that time.

## 2. Prepare schema and application together

Review required migrations against the target's recorded schema before application. Routine non-destructive changes are pre-approved; destructive or hard-to-reverse changes require explicit owner approval and a preservation/rollback plan. Do not reset a shared target or rewrite applied migration history.

Deploy application and schema changes compatibly. In particular, the standalone assignment migration changes retired draft/published states to active and removes assignment Publish/Unpublish; older clients cannot be treated as compatible. Regenerate/check database types and policies for the applied schema.

### Lesson curriculum cutover

Migrations `20261212120000` through `20261212150000` change the database, RPC and JSON contracts used by the web application, staff API, MCP tools and background publication worker. Coordinate a single development cutover. Before applying them, record the running application revision, migration versions, available database recovery point, and counts and identities of lessons, releases, progress, grants, coupon redemptions, taught-session records and scheduled publications. Verify the upgrade fixtures and generated database types from the disposable CI database. Projects with the original migration ledger can already contain the pre-baseline schema. Compare their installed schema and migration history before selecting the new migrations.

Quiesce development writes and old application consumers during the switch. Apply the verified forward migrations in timestamp order, preserving the target’s existing migration history, then switch to the matching application build. Compare the recorded identities and historical relationships, check every lesson has a placement, and exercise staff editing, student access and cross-academy denial before reopening writes. If a migration transaction fails, inspect the last committed migration and correct the failure before proceeding. Once the database uses Lesson contracts, recovery requires a compatible application or a coordinated restore of both the pre-cutover database and application. Record any intervening writes before choosing a restore.

## 3. Configure authentication delivery

Use the source-specific setup for [send-whatsapp-auth](../../supabase/functions/send-whatsapp-auth/README.md), [student-onboarding](../../supabase/functions/student-onboarding/README.md) [account-password](../../supabase/functions/account-password/README.md) and [account-contact](../../supabase/functions/account-contact/README.md). The first authenticates a signed hook; the others authenticate a user JWT. Their JWT deployment flags are not interchangeable.

Enable phone confirmation and configure the Send SMS Hook secret. Supply the approved production Authentication template/language, Meta sender ID/token and applicable provider configuration. Production uses the actual requested phone, not a redirected test recipient.

Inbound WhatsApp verification (inbound-first signup and parent links by a message the person sends) runs in the Worker, not an Edge Function; configure it with [WhatsApp verification](whatsapp-verification.md). When it is enabled, signup creates accounts through the Auth admin API after the message arrives and never calls the Send SMS Hook, so signup does not depend on an approved outbound authentication template. Password recovery, account phone changes and the outbound parent code still send through the hook/functions above; they remain unavailable wherever outbound authentication messages are rejected. Set `WHATSAPP_SIGNUP_VERIFICATION=code` to keep the legacy outbound-code signup.

Disable WHATSAPP_DEVELOPMENT_MODE and remove development recipient/OTP-log overrides. Check every function for production logging behavior. Keep template payload instructions matched to source; a development utility template is not the production authentication template.

### Current authentication/session behavior

Web uses cookie authority; v1 uses verified bearer authority. Both reject recovery-only phone-code sessions. Database request checks also enforce revoked/recovery session restrictions; public project keys are not staff identity. See [authority](../../src/lib/supabase/authority.ts).

Password recovery verifies the OTP server-side, keeps the resulting tokens in the HttpOnly recovery-route cookie for the ten-minute recovery window, sets the password, then attempts global sign-out. A password rejection can be retried within that window; a sign-out failure after password update is a distinct outcome. Do not repeat the older server-memory recovery description. See [recovery source](../../src/modules/auth/recovery.ts).

Settings password change verifies a code to the current account phone, updates the password under the user's own session and keeps it; hosted Auth revokes the other sessions. Keep Auth's secure password change and current-password requirement off unless the function's adapter is updated first (see [account settings](../../src/modules/account/README.md)). The `avatars` Storage bucket and its policies come from migration `20261018150000_account_profile_settings.sql`; no dashboard bucket setup is needed.

Account/parent verification is global student setup, not academy enrollment. The product invite/returning rules do not establish that the source's academy joining flow is deployed.

## Development video setup (Bunny Stream)

Bunny Stream is the owner-selected development video provider. The content module implements resumable direct uploads (TUS), processing-state checks, signed staff previews and signed student playback after Edra's access checks. See the [content module](../../src/modules/content/README.md) for the current source boundary; credentials alone do not establish browser/provider verification.

Use an Edra-owned Bunny account and a Stream video library dedicated to development. Storage regions are a library setting, not a per-request option: Frankfurt (`DE`) is always the library's main storage region, and London (`UK`) must be added as a replication region, either when creating the library in the dashboard or through `POST https://api.bunny.net/videolibrary` with `"ReplicationRegions": ["UK"]` and the account API key. Replication regions cannot be removed later. The account API key is a setup credential only; Edra never needs it at runtime.

Keep these server-only values in the ignored `web/.env.local`, never in `VITE_` variables or committed files:

- `BUNNY_STREAM_LIBRARY_ID` and `BUNNY_STREAM_API_KEY` (Stream > API): create, read and delete library videos and sign TUS upload credentials.
- `BUNNY_STREAM_CDN_HOSTNAME` (the library's `vz-….b-cdn.net` host) and `BUNNY_STREAM_TOKEN_KEY` (the library's CDN token authentication key): signed HLS playback and posters. Enable CDN token authentication on the library so unsigned playlist, segment and thumbnail requests are refused.
- `BUNNY_STREAM_READONLY_API_KEY` (optional): verifies `X-BunnyStream-Signature` on processing callbacks to `/api/webhooks/bunny`. Configure the library webhook only on a deliberately reachable deployment; the editor also checks processing status without a callback. Do not point development webhooks at production.

Playback URLs carry a Bunny CDN directory token scoped to the video's folder, so the playlist, renditions, segments and seek sprites share one credential. Players renew before it expires; the web player swaps the renewed token into later segment requests.

The implementation must authorize uploads, verify processing callbacks and issue signed playback only after Edra's access checks. Use the configured cloud Supabase application target for hosted integration checks and disposable GitHub Actions databases for schema/RLS verification; Bunny Stream does not replace these checks. No local Supabase database is required.

References: [TUS resumable uploads](https://docs.bunny.net/stream/tus-resumable-uploads), [Stream webhooks](https://docs.bunny.net/docs/stream-webhook), [CDN token authentication](https://bunny.net/docs/cdn/security/token-authentication/advanced.md), [replication](https://bunny.net/docs/stream/replication) and [Get Video](https://docs.bunny.net/api-reference/stream/manage-videos/get-video). These are setup instructions, not evidence of provider verification or deployment.

## 4. Run release checks

Run the relevant [web checks](../engineering.md#verification). Verify required database operations/policies on the authorized target. Confirm HTTPS, origins, authentication authority and operational error reporting.

Using controlled phones, verify signup/OTP, sign-in/recovery and parent verification against the selected deployment. Test academy isolation and the actual staff workflows being released. Student-academy access, content, parent delivery and native capabilities are released only when their own implementation is verified; an outbox or route file alone is insufficient.

Record which source/build/cloud/provider checks passed and what remains. Provider credentials/templates, DNS, signing and distribution are concrete release operations, not changes performed by this documentation review.
