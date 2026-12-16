# Student lessons for native clients

How the native student app reads the Lessons library, a unit page and a lesson's details. Exact schemas are in the [student lessons OpenAPI](student-lessons.openapi.yaml). Product rules: [learning access](../product/domains/learning-access.md) and [lessons and learning releases](../product/domains/content-and-learning.md#student-experience). Transport, credentials and session handling are the same as [student onboarding](student-onboarding.md#transport-and-credentials). Source contract only; see [Deployment and gaps](#deployment-and-gaps).

## Terms

- A **unit** is a top-level curriculum section, the academic chapter (such as Unit 1) that staff create in a program's tree. Its id is that section's id.
- A lesson placed directly at a program root has no unit. The library lists it as a `lesson` entry in its authored place.
- Nested sections inside a unit appear on the unit page as `section` nodes. Lessons are always leaves.
- **Scope** is `show=mine` (default, My lessons: held lessons, including expired unrevoked access) or `show=all` (Show all: also eligible publications and upcoming first publications). Keep the scope from the library when opening a unit.

## Library

`GET /api/v1/student/lessons[?show=all][&academy_id=…]`

- One group per connected academy, in the academy selector order, or only `academy_id` (an unknown id answers `404`). Use `academy_id` for a selected academy and omit it for All academies.
- `status: ok` has `entries` in authored order. `unavailable` means learning cannot be read there now: `access` explains why (`suspended`, `not_started`, `no_current_year`). If `access` is `active`, the database refused the read for another reason. Do not treat it as a failure or an empty library. `failed` means only that academy could not be read: show it with retry while the others stay usable.
- A `unit` entry has `title`, `artwork`, `lessons` (`completed` of `total` published lessons visible in the scope, plus `upcoming`) and `continue_lesson_id` when the academy's Continue lesson is inside it. Counts follow the scope, so My lessons and Show all can show different totals for the same unit.
- `truncated: true` indicates the 2,000-lesson limit, overlapping pages or inconsistent counts. Pages do not share a snapshot. Duplicate lessons appear once. A missing unit on an incomplete read returns 503 because visibility could not be determined.

## Unit page

`GET /api/v1/student/academies/{academyId}/units/{unitId}[?show=all]`

- `unit` repeats the library summary for the banner, and `academy` adds the academy name and banner artwork.
- `children` is the tree in authored order: `section` nodes with their own `lessons` counts and `children`, and `lesson` rows.
- `expand` lists the section ids to open the first time: the path to the Continue lesson and, in Show all, to the next upcoming lesson or else the newest publication of the last seven days. After that, keep the student's own expansion and scroll position for this academy, unit and scope, and restore them on Back.
- `404` means the unit has no lesson visible in this scope, the id is a nested section or root lesson, or the academy is not connected. Return to the library.

## Lesson rows and states

Each `lesson` row has `state`, `lock_reason`, `blocker`, `access`, `progress`, `published_at` or `scheduled_for`, `artwork` and `continue`.

| `state` | Meaning | Typical presentation |
| --- | --- | --- |
| `completed` | Active access; every published explanation watched (90% unique coverage) and every attached assessment officially submitted | Watched |
| `resume` | Active access; started but not complete | Resume |
| `start` | Active access; nothing watched yet | Start |
| `locked` + `lock_reason: lesson_order` | Active access, but an earlier required lesson is not yet watched; `blocker` names it, or has null fields when the student cannot see it | Locked, open the blocker if named |
| `locked` + `lock_reason: access` | No grant yet (attendance, coupon or staff grant needed; prerequisites may apply) | Locked |
| `expired` | The latest grant expired | Expired, with `access.expires_at` |
| `revoked` | The latest grant was revoked; older grants never apply again | Revoked, contact the academy |
| `upcoming` | First publication scheduled (Show all only); only title, place and `scheduled_for` | Upcoming, no link |

Access takes precedence over progress. An expired or revoked lesson keeps its `progress` but does not read `completed`. Progress never grants access. Show `scheduled_for` in the academy's time zone (Africa/Cairo).

`artwork` is a catalog id from Edra's bundled vector library with an optional tint. Lessons use their own artwork or the nearest ancestor section's. Units and sections carry only their own artwork. `null` means none. Show the built-in fallback for `null` or an id the app does not bundle.

## Lesson detail

`GET /api/v1/student/academies/{academyId}/lessons/{lessonId}` returns the lesson's `state` (as above), `access` and `access_days`, `prerequisites_met` and `prerequisites`, `coupon_type`, `extension_available`, ordered `items` and `place` (ancestor sections and the Next lesson in authored order).

- Items are `explanation`, `document`, `assessment` and `answer`, in teaching order. `available` is the server's current answer for that item. Explanations and documents need active access. An assessment must be openable under its own rules, and answer material needs qualifying work. The required-order gate is reported by the lesson `state`, not by item flags.
- Item `progress` carries completion, watched seconds, duration and the saved resume position for the student's own activity.
- Item titles are visible while a lesson is locked, as on the web portal. The response never contains playback ids, provider ids, storage paths or signed links.
- `extension_available` means the academy's annual self-service extension is unused. Activating it, redeeming coupons, authorizing playback or documents and saving progress are separate operations: see [student playback](student-playback.md).
- `404` covers upcoming, draft, archived, other-track and other-academy lessons.

## Errors and refresh

- `403 LEARNING_UNAVAILABLE` on a unit or lesson: `details.reason` is `suspended`, `not_started`, `no_current_year` or `unavailable`. Clear protected lesson data for that academy and show the academy state. ID and official records keep their own endpoints.
- `401 UNAUTHENTICATED`: refresh the session once, then sign in again. `403 STUDENT_ACCOUNT_REQUIRED`: a staff account cannot use the student app.
- `429 THROTTLED`: wait `Retry-After`. `503 SERVICE_UNAVAILABLE`: keep the current view and offer retry.
- Every operation is a read and safe to repeat. On pull-to-refresh, keep the current view, expansion and scroll position. Discard responses that arrive after the account, academy or scope changed.

## Deployment and gaps

- Handlers: `src/modules/learning/v1.ts`, with the pure projection in `src/modules/learning/units.ts`. Database reads: `list_my_lesson_curriculum`, `get_my_content_lesson`, `get_my_lesson_place` (existing) and `list_my_curriculum_artwork` (migration `20261227130000_student_curriculum_artwork.sql`). Without that migration, artwork reads as `null`.
- The library and unit page read each academy's curriculum in pages of 100 lessons, up to 2,000 per academy.
- Not included: search and the player's Next/auto-advance selection. Playback and document authorization, progress writes, coupon redemption and extension activation are in [student playback](student-playback.md); Home's Continue learning is in [student Home](student-home.md).
- Source contract only. CI database assertions cover the artwork read; no deployment, hosted or device verification is claimed.
