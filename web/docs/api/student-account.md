# Student Account API (`/api/v1/student/account`)

Bearer-only endpoints for the signed-in student's global identity, profile photo, verified phone changes, verified password change, account deletion and persisted preferences. Protected by `withStudentApi` (staff accounts and recovery-only sessions are refused; mixed cookie + bearer requests are rejected).

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/student/account` | Reads full name, display name, resolved `name`, short-lived signed avatar URL, opaque `avatar_version`, verified login/parent phones, read-only `level_id`/`level_label`, and `preferences`. Never returns internal storage paths. |
| `PATCH` | `/api/v1/student/account` | Updates `{ full_name, display_name }` (`display_name` may be `null` to fall back to `full_name`). Reuses `saveProfileFor` (1–200 chars, whitespace collapsed). Never alters academy student record names. |
| `POST` | `/api/v1/student/account/avatar` | Multipart `FormData` (`file`, optional `expected` 32-hex `avatar_version`). Accepts JPEG/PNG/WebP square crop ≤ 900 KB; re-encodes via `encodeAvatar` (512 px WebP, metadata stripped) and atomically swaps via `set_my_avatar`. Returns `409 ACCOUNT_CONFLICT` with `details.current` if `expected` is stale. |
| `DELETE` | `/api/v1/student/account/avatar` | Optional `?expected=<32-hex>`. Removes the caller's avatar and reconciles orphaned objects. Returns `409 ACCOUNT_CONFLICT` if stale. |
| `PATCH` | `/api/v1/student/account/preferences` | Updates any non-empty subset of `time_format` (`12h`\|`24h`, stored on `public.profiles`), `auto_advance`, `playback_speed` (`0.75`\|`1`\|`1.25`\|`1.5`\|`1.75`\|`2`), `push_classes`, `push_assignments`, `push_exams`, `push_announcements`, `class_reminder_minutes` (`0`\|`15`\|`30`\|`60`), and `save_recent_searches` (stored on `public.student_preferences`). |
| `GET` | `/api/v1/student/account/contacts` | Forwards `{ action: "status" }` to the `account-contact` Edge Function with the caller's bearer token. Returns verified phones and unfinished session-bound operations. |
| `POST` | `/api/v1/student/account/contacts` | Forwards validated `start`, `resend`, `verify`, `complete`, or `cancel` action to `account-contact`. |
| `POST` | `/api/v1/student/account/password` | Forwards validated `request`, `verify`, `complete`, or `cancel` action to `account-password`. Keeps the current session and revokes all other sessions on completion. |
| `POST` | `/api/v1/student/account/deletion` | Requires `{ confirmation: "delete my account" }` (case-insensitive, trimmed). Deletes avatar objects and calls `delete_my_account()` (anonymizes profile to `"Deleted user"`, removes student profile & cascading `student_preferences` and push devices, staff push devices, web push subscriptions and staff preferences (migration `20270118120000`), bans Auth user and ends all sessions). Refuses academy owners (`409 ACCOUNT_CONFLICT`, `reason: "owner_must_transfer"`). |
