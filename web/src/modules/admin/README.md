# Edra Admin

Platform analytics, API health telemetry, and customer/commercial management served exclusively on the fourth platform origin (`admin.edra.localhost` on development ports 3000–3004; explicit `VITE_EDRA_ADMIN_ORIGIN` / `EDRA_ADMIN_ORIGIN` HTTPS origin in hosted deployments).

## Security and access boundary

- **Origin and edge gate**: The Worker gateway (`src/lib/server/gateway.ts`), SSR loader (`loadAdminShellServer`), and every admin RPC guard (`requireAdminRead`, `requireAdminBillingEdit`, `requireAdminAccessManager`) require `classifyHost(host) === "admin"` and verify Cloudflare Access JWTs (`CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD` in hosted deployments) before checking Supabase session cookies and `edra_auth.session_allowed()`.
- **Origin enforcement on writes**: Customer, billing, and access mutations require an exact `Origin` match against `platformOrigin("admin")` and reject `sec-fetch-site: cross-site`.
- **Server-managed registry**: Authorization is stored exclusively in `edra_private.platform_admins`, keyed to verified Supabase user IDs with base read roles (`developer`, `product_manager`) and separate boolean permissions for `can_edit_customers_billing` and `can_manage_access`. Academy memberships and Developer mode confer zero platform permissions.
- **Edra Team concerns**: Migration `20261202210000_platform_team.sql` keeps one internal academy (`academies.platform_team`, browser writes refused). Granting or restoring platform access makes the admin an active Admin member, so the existing concerns panel (staff room, direct and group chats) works in the admin header; revocation suspends that membership. Admin metrics, customer and billing reads exclude it through `edra_private.admin_hidden_academy`, and the staff app never lists or opens it. The membership confers no platform permission. The sidebar shows Back to staff only when the admin also belongs to a real academy.
- **No caching across identities**: Server responses carry `private, no-store`, browser TanStack Query keys are scoped by verified `userId` (`adminRootKey(userId)`), and `AdminShell` + `AuthProvider` clear admin query state on sign-out, identity change, or live revocation.
- **Audit trail**: Access grants/updates/revocations write to `edra_private.platform_access_events`; customer and billing mutations write to `edra_private.platform_commercial_events` (actor, target, timestamp, changed fields).

## Platform metric definitions (Africa/Cairo)

Known synthetic accounts and academies (`edra_private.dev_runs` / `edra_private.dev_accounts`) are excluded across all Overview and customer counts.

- **Concurrent live users**: Distinct signed-in nonsynthetic web accounts with foreground activity in the last 120 seconds (`edra_private.web_presence`), fed by throttled heartbeats (`POST /api/presence/heartbeat`) from staff and student web portals and deduplicated across tabs and devices. Refreshes independently of historical `7d / 30d / 90d` filters.
- **Accounts**: Distinct non-deleted nonsynthetic `auth.users` globally; when filtered to an academy, counts distinct verified student links (`student_records.linked_user_id` where not archived) plus nonsuspended `academy_memberships` accounts.
- **Student records**: Nonarchived `student_records` inside open (`closed_at is null`) academic years, including unlinked students.
- **Staff**: Globally deduplicated nonsuspended `academy_memberships` (`suspended_at is null`); when scoped to an academy, breaks down counts by `owner`, `head_admin`, `admin`, and `instructor`.
- **Academies**: Current nonsynthetic academies plus period creation counts.
- **Sessions**: Nonarchived `teaching_sessions` started in the reporting window (`started_at`), split between `live` (`ended_at is null`) and `ended`.
- **Assessments**: Total exams (`public.exams`, counting retired/converted quizzes once through `exams`) and assignments (`public.assignments`), distinguishing draft (`preparing` / unready) and published/active counts.
- **Overview ranges**: The page fetches once per academy filter: `admin_overview` at 90 days plus `admin_overview_series` (180 Cairo days, the last 48 hours by hour, and active accounts for 24h/7d/30d/90d from each account's latest sign-in or session refresh). The 24h/7d/30d/90d switch is computed in the browser against the prior equal window. Headline cards: live users, active accounts, academies, sessions and hours watched; other series live in the trend chart. Playback is daily only, so 24h hours watched compares today with yesterday.
- **Hours watched**: Bounded, retry-safe `played_seconds` deltas (`edra_private.content_playback_daily` recorded by `save_my_content_progress`) including replays and excluding pauses, seeks, and stalls, aggregated by academy and Cairo date. Reports tracking start date (`edra_private.platform_tracking_metadata`), verified Mux/YouTube coverage, and explicit `not_started` / `partial` / `active` states (distinct from `0` and without fabricating prior hours from unique-range video progress).

## API health telemetry

- **Single request-boundary instrumentation**: `src/lib/server/gateway.ts` calls `emitApiTelemetry` asynchronously after response without delaying or failing the original response, recording only normalized `routeGroup`, `method`, numeric `status`, server `durationMs`, `trafficType` (`public_api` | `server_fn`), server-resolved `academyId` (or unattributed), and `environment` to Cloudflare Workers Analytics Engine (`EDRA_ANALYTICS`). Zero request/response bodies, query strings, headers, cookies, or tokens are emitted.
- **Query & operational context**: `src/lib/cloudflare/analytics.server.ts` queries the Analytics Engine SQL API with sampling correction (`_sample_interval > 1`) across the 90-day retention window and reads Worker-wide Cloudflare GraphQL telemetry alongside explicit `unconfigured`, `unavailable`, `partial`, and `sampled` states.

## Customers and estimated monthly billing

- **Commercial workspace**: `edra_private.academy_customers`, `academy_customer_notes`, `academy_billing_terms`, `academy_billing_quantities`, and `platform_commercial_events` operate independently of academy memberships and academic lifecycles. Self-serve academy creation remains unchanged.
- **Billing rules**: A plan can have a flat monthly fee, a rate multiplied by the manually confirmed student quantity, or both. Named monthly fees are part of each effective-dated plan version and share its currency. The monthly estimate is unavailable when a per-student component has no confirmed quantity as of the selected Cairo date. Historical estimates use the terms and quantity active on that date. Customer directory estimates are grouped by currency.
- **One-time charges**: Record a named fee or an individual order charge with its own currency and Cairo effective date. These charges appear in the customer record and commercial history. The workspace estimates recurring billing and records charges without generating invoices or collecting payments.
