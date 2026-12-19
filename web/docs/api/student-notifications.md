# Student Notifications & Announcements API (`/api/v1/student/*`)

Bearer-authenticated student endpoints for the notifications inbox, announcement detail, curated reactions, and native push device lifecycle.

**Scope:** Notifications, published announcements, and explicitly shared student academic notes. Academic notes are read-only (no reactions, no student composer), share read state across Notifications and Profile → Academic notes, expose only the latest explicitly shared version (private edits retain the prior shared version), and disappear from lists, search, and deep links when retracted.

All endpoints use `withStudentApi` (bearer session only; rejects staff, revoked, and recovery sessions, and mixed cookie+bearer credentials). Every read and mutation rechecks the caller's connected academies, open academic year, and current unarchived annual record in Postgres `SECURITY DEFINER` functions.

## Endpoints

### `GET /api/v1/student/notifications`
Returns the student's unified inbox across connected academies (or one `academy_id`).

- **Query params:**
  - `academy_id` (UUID, optional)
  - `filter`: `all` (default) | `unread` | `notes` (combines announcements + shared academic notes; `announcements` remains accepted for compatibility)
  - `before` (ISO-8601 datetime with offset) and `before_id` (UUID): keyset pagination pair (both or neither)
  - `limit`: `1..50` (default `30`)
- **Response (`200`):**
  - `scope`: `{ academy_id, filter }`
  - `time_zone`: `"Africa/Cairo"`
  - `unread`: authoritative unread count (announcements + student notifications, never academic notes)
  - `has_more`: boolean
  - `items`: chronological (newest first) array of `{ id, kind, category, academy_id, academy_name, title, preview, author_name, created_at, edited_at, read, target }`.
  - Safe preview rule: `result_published` always returns `"Your result is ready."` and never exposes scores or marks.

### `POST /api/v1/student/notifications/read-all`
Marks all unread published student announcements and student notifications read (optionally scoped to `academy_id`). Never touches academic notes.

- **Body:** `{ academy_id?: string | null }`
- **Response (`200`):** `{ marked_announcements, marked_notifications, unread }` (`unread` is the authoritative remaining unread total across all connected academies).

### `POST /api/v1/student/notifications/{notificationId}/read`
Marks a single non-announcement student notification read.

- **Body:** `{ academy_id: string }`
- **Response (`200`):** `{ read: boolean }`

### `GET /api/v1/student/announcements/{announcementId}?academy_id={academyId}`
Opens one published announcement addressed to the signed-in student, marks it read, and rechecks any linked class.

- **Response (`200`):**
  - Published: `{ kind: "announcement", state: "published", id, academy_id, time_zone, title, body, published_at, edited_at, academy, context, author: { name }, linked_class, read, reactions, my_reaction }`.
  - Withdrawn / unavailable: `{ time_zone, state: "withdrawn" | "unavailable" }` (never leaks body, author, or reactions).
  - Privacy: `author` omits internal `avatar_path`; `reactions` contains aggregate `{ emoji, count }` only, never reactor names or identifiers.
  - `linked_class` is `null` when unattached, online-only, archived, or inaccessible to this student.

### `PUT /api/v1/student/announcements/{announcementId}/reaction`
### `DELETE /api/v1/student/announcements/{announcementId}/reaction?academy_id={academyId}`
Race-safe, retry-safe reaction command setting the student's single desired reaction (`PUT { academy_id, emoji }`) or clearing it (`DELETE`).

- Enforces the 6 curated student reactions: `👍`, `❤️`, `👏`, `🔥`, `🙏`, `🎉`. Rejects any other value with `400 INVALID_REQUEST`.
- Rejects withdrawn announcements (`409 ANNOUNCEMENT_WITHDRAWN`) and non-recipient / unknown targets (`404 NOT_FOUND`).
- **Response (`200`):** `{ reactions: [{ emoji, count }], my_reaction: string | null }` (aggregate counts only, positive counts only).

### `POST /api/v1/student/push-devices`
### `DELETE /api/v1/student/push-devices?device_id={deviceId}`
Registers/rotates or unregisters a native device push token.

- `POST` body: `{ platform: "ios" | "android", provider: "apns" | "fcm" | "expo", token, device_id }`. Taking over a token previously bound to another account deletes the prior owner's device row and cascades their pending deliveries.
- `DELETE` removes the caller's device binding. Account deletion cascades automatically via `student_profiles(user_id)`.

## Event Producers, Scheduling & Push Dispatch

- **Event-driven DB triggers** (same transaction as the domain write, idempotent via `unique(record_id, kind, source_key)`):
  - `result_published` (`category = 'exams'`): `AFTER INSERT` triggers on `public.assignment_result_effects` and `public.exam_result_effects` (matching `parent_messages` suppression/change rules; skips `solutions_qualified` and unscored assignment statuses; always writes `"Your result is ready."` without marks).
  - `lesson_published` (`category = 'classes'`): `AFTER UPDATE` trigger on `public.content_lessons` on first publication (`old.published_revision = 0` → `published_revision > 0`, `state = 'published'`), targeting active non-suspended students matching the program's open year, level, and track.
- **Cairo-timed scheduled producer (`public.generate_due_student_notifications`, `service_role` only)**:
  - Runs every minute from the Cloudflare Worker cron trigger (`web/src/server.ts`) before `runStudentNotificationDispatch()`, bounded per tick and idempotent:
    - `class_reminder`: upcoming `Africa/Cairo` planned schedule occurrences and materialized sessions for active non-suspended `in_person` students, honoring `student_preferences.class_reminder_minutes` (`15`, `30`, `60`; default `30`; `0` = off).
    - `assignment_due`: active ready assignments due today in `Africa/Cairo` (`due_at > now()`) for eligible unsubmitted, non-excused students.
    - `exam_opening`: ready open exams within a 1-hour lookback of `opens_at` for eligible discoverable students without an accepted submission.
    - `exam_closing`: multi-day open exams closing today in `Africa/Cairo` for eligible discoverable students without an accepted submission.
- **Post-command & cron dispatch**:
  - Publishing an announcement (`saveAnnouncement`), announcing assignment/exam results (`publishResults`, `announceResults`), and publishing a lesson (`changeLesson`) schedule `runStudentNotificationDispatch()` via `afterResponse` (`waitUntil`); the per-minute cron trigger (`web/src/server.ts`) runs due generation, scheduled announcements, and push retries.
  - `runStudentNotificationDispatch()` resolves `createStudentPushSenderFromEnv()` (`web/src/modules/notifications/native-push.server.ts`) automatically using WebCrypto and standard `fetch` for Cloudflare Worker compatibility: APNs token-based HTTP/2 (ES256 JWT) for iOS and FCM HTTP v1 (RS256 service-account JWT → OAuth2 token) for Android.
  - `claim_student_notification_deliveries(p_limit, p_providers)` filters leased rows to currently configured providers and rechecks current preferences, unread state, membership, suspension, offering availability, and underlying entity state before leasing. When one or both providers are unconfigured, unconfigured-provider rows stay `pending` without losing deliveries or burning retry attempts.
  - `POST /api/v1/student/push-devices` and `student_push_devices` enforce platform/provider consistency (`ios` → `apns` or `expo`; `android` → `fcm` or `expo`).
  - **Payload & privacy**: deep links are strictly allowlisted to `edra-student://notifications` and `edra-student://announcements/{academyId}/{announcementId}`; Android notifications use channel `edra-student-default`; result previews never expose marks; device tokens, keys, provider JWTs, and message content are never logged.
  - **Deployment configuration**: see [deployment](../technical/deployment.md#edra-student-native-push-apns--fcm-http-v1) for the exact `STUDENT_PUSH_*` Worker secrets/vars. No real credentials are committed and no external push traffic is sent in local development or CI.

### `GET /api/v1/student/academic-notes`
Returns the student's Profile → Academic notes history across connected academies (or one `academy_id`), sharing read state with Notifications.

- **Query params:** `academy_id` (UUID, optional), `before` + `before_id` (keyset pair), `limit` (`1..50`, default `30`).
- **Response (`200`):** `{ scope, time_zone, unread, has_more, items: [{ id, academy_id, academy_name, author_name, excerpt, created_at, updated_at, read, record_count }] }`.

### `GET /api/v1/student/academic-notes/{noteId}?academy_id={academyId}`
Opens one explicitly shared academic note for the signed-in student, marks it read (shared read state), returns the latest explicitly shared version (never private edits), and rechecks authority for every attached record link (`session`, `assignment`, `exam`, `content_lesson`, or `result`).

- **Response (`200`):**
  - Published: `{ kind: "academic_note", state: "published", id, academy_id, time_zone, title, body, published_at, updated_at, academy, context, author: { name }, links, read: true, reactions_supported: false }`.
  - Retracted / unavailable: `{ time_zone, state: "withdrawn" | "unavailable" }` (never leaks body, author, or links).
  - Reactions policy: academic notes never support reactions (`reactions_supported: false`); calling the announcement reaction endpoint with an academic note id returns `404 NOT_FOUND`.

## Migration & Tests
- Migrations: `web/supabase/migrations/20270102120000_student_notifications_announcements.sql`, `web/supabase/migrations/20270103120000_student_academic_notes.sql`
- SQL suites (disposable CI DB): `web/supabase/tests/student_notifications.sql`, `web/supabase/tests/student_academic_notes.sql`
- Unit tests: `web/src/modules/notifications/student-v1.test.ts`, `web/src/modules/notes/student-v1.test.ts`, `web/src/modules/notifications/student-dispatch.server.test.ts`, `web/src/modules/notifications/native-push.server.test.ts`
