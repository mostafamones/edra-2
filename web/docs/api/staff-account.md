# Staff Account API (`/api/v1/account`)

Bearer-only endpoints for the staff app's account settings and native push registration. Protected by `withStaffApi`: any signed-in account with a live password session (no academy or membership needed; recovery-only and revoked sessions are refused; mixed cookie + bearer requests are rejected with `400 AMBIGUOUS_AUTHENTICATION`; per-user read/write throttling). Responses are snake_case JSON; errors use the shared envelope (`error.code`, `error.message`, optional `error.details`).

Handlers: `src/modules/account/v1.ts` (`account`, `accountAvatar`, `accountContacts`, `accountPreferences`, `accountDeletion`) and `src/modules/notifications/staff-v1.ts` (`accountPushDevices`). They reuse the student account operations (`saveProfileFor`, `uploadAvatarFor`, `removeAvatarFor`, the `account-contact` Edge Function); the rules are the same as the [Student Account API](student-account.md).

Requires migrations `20270112120000_staff_account_preferences.sql`, `20270112130000_staff_native_push.sql` and, for deletion, `20270118120000_account_deletion_device_cleanup.sql`.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/account` | The caller's profile and staff app preferences (below). Never returns storage paths. |
| `PATCH` | `/api/v1/account` | Body `{ "full_name": string, "display_name": string \| null }` (both keys required, no others). Returns `{ full_name, display_name, name }`. Validation failures answer `400 INVALID_REQUEST` with `details.field_errors.{full_name,display_name}`. |
| `POST` | `/api/v1/account/avatar` | Multipart `file` (JPEG/PNG/WebP square crop ≤ 900 KB) and optional `expected` (32-hex `avatar_version` the client saw; empty or absent means "no picture"). Returns `{ avatar_url, avatar_expires_at, avatar_version }`. `409 ACCOUNT_CONFLICT` with `details.reason: "avatar_conflict"` and `details.current` when `expected` is stale; `422 UNSUPPORTED_MEDIA` for non-multipart or undecodable images; `422 ATTACHMENT_TOO_LARGE` for empty or oversized files. |
| `DELETE` | `/api/v1/account/avatar?expected=<32-hex>` | Removes the picture if `expected` matches. Returns `{ avatar_url: null, avatar_expires_at: null, avatar_version: null }`; same conflict handling. |
| `GET` | `/api/v1/account/contacts` | `account-contact` `status`: `{ login_phone, parent_phone, operations: [...] }` for this session. |
| `POST` | `/api/v1/account/contacts` | `{ action: "start", purpose: "login_phone", phone }`, `{ action: "resend" \| "complete" \| "cancel", operation_id }`, `{ action: "verify", operation_id, code }`. Only `login_phone` is accepted here (`parent_phone` → `400`). Errors and `429 THROTTLED` (`details.reason: "cooldown" \| "rate_limited"`, `retry_at`, `Retry-After`) match the student endpoint. |
| `PATCH` | `/api/v1/account/preferences` | Any non-empty subset of `{ time_format: "12h" \| "24h", push_messages, push_mentions, push_added }` (booleans). Returns `{ preferences: {...} }`. Unknown keys or an empty body → `400`. |
| `POST` | `/api/v1/account/deletion` | Requires `{ confirmation: "delete my account" }` (case-insensitive, trimmed; no other keys). The same erasure as the web Security page and the student endpoint: deletes avatar objects and calls `delete_my_account()`, which anonymizes the profile to `"Deleted user"`, removes memberships, push devices, web push subscriptions and staff preferences, bans the Auth user and ends every session. Returns `{ deleted: true }`; the app then signs out locally. A wrong phrase → `400 INVALID_REQUEST` (`reason: "invalid_confirmation"`); academy owners → `409 ACCOUNT_CONFLICT` (`reason: "owner_must_transfer"`). |
| `POST` | `/api/v1/account/push-devices` | Registers or rotates this installation's push token for the staff app. Returns `201`. |
| `DELETE` | `/api/v1/account/push-devices?device_id=` | Unregisters this installation. Returns `{ removed: boolean }`. |

### `GET /api/v1/account`

```json
{
  "user_id": "uuid",
  "full_name": "Omar Adel",
  "display_name": null,
  "name": "Omar Adel",
  "avatar_url": "https://…signed…",
  "avatar_expires_at": "2026-12-23T11:00:00.000Z",
  "avatar_version": "32 hex chars",
  "login_phone": "+201001234567",
  "preferences": { "time_format": "12h", "push_messages": true, "push_mentions": true, "push_added": true }
}
```

`name` is the display name, else the full name. `avatar_url` lives one hour; re-read the account to refresh it. `time_format` is shared with the web app (`profiles.time_format`). The push flags live in `staff_preferences` and default to `true` until first changed.

### Push devices

Body (same shape as `/api/v1/student/push-devices`):

```json
{ "platform": "ios" | "android", "provider": "apns" | "fcm" | "expo", "token": "16–512 chars", "device_id": "8–128 chars" }
```

`ios` requires `apns` and `android` requires `fcm` (or `expo` for either; Expo tokens are stored but not delivered). Token and device id contain no whitespace or control characters. Response: `{ "id": "uuid", "platform": "ios", "provider": "apns", "registered_at": "…" }`. Re-registering the same `device_id` replaces its token; registering a token another account holds moves it to the caller and drops the other account's queued pushes. Unregister on sign-out. Web global sign-out also forgets every staff device of the account.

APNs tokens must belong to bundle id `com.mostafamones.edra` (the `STAFF_PUSH_APNS_BUNDLE_ID` topic); FCM tokens to the Android app `com.mostafamones.edra` in the same Firebase project as the student app.

## Staff native push

Concern notifications (added, message, mention, settled, reopened) are queued for every registered device of the recipient in the same transaction that creates the in-app notification. At delivery the server rechecks current state exactly as browser push does — still unread, the recipient is still an active participant with the same membership identity, the message is not deleted, and for ordinary messages the concern is not muted and no web tab has a fresh focus heartbeat — plus the recipient's preference: `push_messages` for ordinary messages, `push_mentions` for mentions, `push_added` for being added. Settled and reopened have no separate preference. Undelivered pushes expire after one hour.

Payload (APNs custom keys beside `aps`; FCM `data` strings):

| Key | Value |
| --- | --- |
| `aps.alert.title` / `notification.title` | Current concern title (for direct messages, the other participant's name), ≤ 120 chars. |
| `aps.alert.body` / `notification.body` | Same line as browser push: `"<actor>: <text or media summary>"`, `"<actor> mentioned you: …"`, `"<actor> added you"`, `"<actor> settled this concern"`, `"<actor> reopened this concern"`; direct messages show only the text; deleted messages read "Message deleted". ≤ 240 chars. |
| `type` | `"concern"` |
| `kind` | `concern_added` \| `concern_message` \| `concern_mention` \| `concern_settled` \| `concern_reopened` |
| `academyId`, `concernId`, `notificationId` | UUIDs to open the concern. |
| `messageId` | UUID; omitted for added/settled/reopened. |

Notifications of one concern collapse into one (`apns-collapse-id` / Android tag `concern:<concernId>`; iOS `thread-id` the same). Android uses channel `edra-staff-default`. The app must recheck access by loading the concern through the concerns API; the payload is display text only. Opening it does not mark anything read; use the concern notification read endpoints.
