# Student Home and ID for native clients

How the native student app loads Home and the student ID after [onboarding](student-onboarding.md). Exact schemas, errors and examples are in the [student Home and ID OpenAPI](student-home.openapi.yaml). Product rules: the student app's Home and ID screens and states, [learning access](../product/domains/learning-access.md) and [student enrollment](../product/domains/student-enrollment.md). Source contract only; see [Deployment and gaps](#deployment-and-gaps).

## Transport and credentials

Same as onboarding student calls: the student origin, `Authorization: Bearer <access token>` of an ordinary phone + password Supabase session, no cookies. `401 UNAUTHENTICATED` (missing, expired, revoked or recovery session): refresh once through Supabase Auth, else sign in again and restore Home. `400 AMBIGUOUS_AUTHENTICATION`: the request also carried a browser auth cookie. `403 STUDENT_ACCOUNT_REQUIRED`: staff accounts have no student Home. `429 THROTTLED`: wait `Retry-After`. Both endpoints are read-only and safe to repeat. Branch on `error.code`, never on `message`.

The account comes only from the token. Neither endpoint takes a user, profile, record or student id.

## Home

`GET /api/v1/student/home` for All academies, or `GET /api/v1/student/home?academy_id=<id>` for one connected academy.

- `academy_id` must be one of `academies[].id`. A malformed id or any other query parameter answers `400 INVALID_REQUEST`; an academy the account is not connected to answers `404 NOT_FOUND`. On 404, reload All academies: the connection may have ended.
- `academies` (all connected academies, name order) and `notifications.unread` (all academies) do not depend on the selection, so the academy selector and the bell need no extra request. An empty `academies` is the no-academy Home: hide the tab bar, search, academy filter and ID shortcut; keep the profile and the Scan QR code and Paste invite link actions.
- Ignore a response whose `scope.academy_id` no longer matches the current selection.

| Field | Screen use |
| --- | --- |
| `date`, `time_zone` | Header date. Show times in the academy time zone (`Africa/Cairo`) unless the account's settings say otherwise. |
| `account.name`, `account.avatar_url` | Greeting with the preferred name (display name, else full name) and the avatar. The picture URL expires at `avatar_expires_at`; reload Home to renew it. |
| `notifications.unread` | Unread dot beside the bell only when greater than zero. Never show a zero badge. |
| `academies[]` | Selector entries with `banner_artwork`/`banner_color`, `start_year` (2026 = 2026/27) and `access`. `has_student_code` says whether that academy's ID has a QR. |
| `continue_learning[]` | Carousel cards: unit artwork and name, `progress.completed`/`progress.total`, and `lesson` for direct resume. A single card has no page dots. Start the carousel at the selected academy's first card. |
| `next_class` | Lead with it on a new term when `continue_learning` is empty. |
| `today[]` | Classes (room in `location`, `live`), assignment deadlines (`due_at`) and exam windows. For exams, `phase` is `opens` or `closes` when that edge falls today, `open` when a bounded window spans the day. Exams without a closing time appear only on opening day. A window is availability, never an attempt timer. |
| `records.results` | My records → Results: `count` and the most recent announced total. Before the first result: `count: 0`, `latest: null`; show a meaningful empty value, not a zero score. Null when no academy in scope has a current record. |
| `records.attendance` | My records → Attendance: `attended` (present plus late) of `total` finalized records. Zeros before the first class. Null when no in-person record is in scope: hide Attendance. |
| `unavailable[]` | Sources that failed (`section`, `academy_id`). Show an inline error with retry for that part and keep the rest. Never present a failed source as empty or caught up. |

Continue learning contains started, unfinished units of My lessons that have a lesson the student can open now: the academy's most recently watched lesson when it belongs to the unit, otherwise the first unfinished, unblocked, active lesson in curriculum order. Most recent activity comes first. A lesson outside any unit is its own card with `unit: null`. Unit `artwork` may be null or unknown to the app; use the academy banner or a built-in fallback. Opening the lesson goes through the lesson APIs, which recheck access; the card itself grants nothing.

## Access states and restrictions

Each academy has `access` and advisory `allowed` flags:

| `access` | `allowed` | Home behavior |
| --- | --- | --- |
| `active` | all true | Everything. |
| `not_started` | records and ID | Registration, level, track, group (from `/ids`), ID and a waiting state. No lessons, work or coupons until teaching starts. |
| `suspended` | records and ID | Restrict only that academy: keep the ID, current-year Results and Attendance and the other academies. Show contact guidance without any reason; Edra never returns one. No lessons, work, answer review, coupons or submissions. |
| `no_current_year` | none | Connected without a current record: no ID, no records. |

The server omits sources an academy is not allowed to serve, and the database refuses them anyway. A restricted source is never listed in `unavailable`. Recheck `access` after any `403` or `404` from detail APIs: an authorization change clears that academy's protected data.

## Student ID

`GET /api/v1/student/ids` returns one ID per academy that has a current-year record, including suspended and not-yet-started participation. Open the selected academy's ID, or the first one for All academies; a profile academy banner opens its own ID. Never remember the last ID. Switch academies by tab or swipe between the returned entries.

- Card face: academy artwork and name, `start_year`, `record.full_name` and **`record.level_name` beneath the name only**, a high-contrast QR and the readable `student_code`. Render the name with its natural direction (Arabic names are common). `details` (track, group, participation) belong in Academy details, never on the card.
- QR: encode `qr_payload` (equal to `student_code`) as the bare text in a standard QR code. The instructor app scans QR and reads the text as the code (trimmed, uppercased, `^[A-Z0-9-]{1,20}$`), then checks the session roster and confirms attendance itself. The payload holds no credential, URL or other personal data; a scan identifies the student and never authenticates or enrolls anyone.
- No code: when `student_code` is null (codes off, no code issued, code retired or replaced, record archived or level changed since issue), show the ID without a QR or code. Never invent, cache-forward or reuse an old code.
- Online only: no offline ID. Do not persist codes or QR images, and keep them out of logs, analytics and crash reports. Clear them on sign-out or account change.

## Security rules

- Identity comes from the bearer session. `academy_id` only selects among the caller's connected academies; it is checked against the account's own list before any academy read.
- Every source is read as the student through the same database reads as the web learning portal (`list_my_lesson_curriculum`, `list_my_classes`, `list_my_assessment_dates`, `list_my_results`, `list_my_attendance`, `list_my_announcements`), plus `list_my_student_cards` and `list_my_curriculum_units`. Each rechecks the account, current open-year record, suspension, year start, audience and publication. Closed years are never read.
- Results expose announced totals only: no marks, part scores, drafts, unannounced corrections or feedback in Home.
- Staff concerns, staff notifications and other students' records are never part of these responses.

## Deployment and gaps

- Source contract only. The target database needs migration `20261227120000_student_home_identity.sql` and the existing student portal, curriculum and announcement migrations. The SQL suite `supabase/tests/student_home.sql` runs only in the disposable GitHub Actions database job.
- `notifications.unread` counts published announcements addressed to the student. Explicitly shared academic notes have no student read model yet and are not counted.
- Suspension contact guidance has no academy contact field in this API; use generic guidance to contact the academy.
- Results and attendance are summaries. The full Results and Attendance screens, Lessons, Work, search and notifications need their own student contracts.
- Home reads at most 1,000 lessons per academy for Continue learning, like the web Home.
