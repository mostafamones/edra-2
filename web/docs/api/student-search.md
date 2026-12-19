# Student Search HTTP API

`GET /api/v1/student/search` provides server-authoritative global search for Edra Student across authorized units, nested curriculum sections, lessons, assignments, exams, and shared notes (published announcements and explicitly shared non-retracted academic notes).

## Authentication and authority

- Bearer token only (`Authorization: Bearer <token>`), verified through `withStudentApi`.
- Rejects unauthenticated, revoked, recovery, staff (`403 STUDENT_ACCOUNT_REQUIRED`), and mixed cookie/bearer requests (`400`).
- Every read derives the student and current annual record from the bearer session through the same caller-scoped database reads as Lessons and Work (`readStudentAcademies`, `readLessonCurriculum`, `readCurriculumArtwork`, `listMyAssignments`, `listMyExams`).
- Suspended, not-started, or closed-year academies are reported as `status: "unavailable"` and their curriculum/work are never queried or returned.
- Responses include `Cache-Control: no-store`.

## Request

`GET /api/v1/student/search?q=<query>&academy_id=<uuid>&type=<all|lessons|work|notes>`

| Parameter | Required | Rules |
| --- | --- | --- |
| `q` | No | Max 120 characters, trimmed. Empty/omitted returns `recent_units` and `authorized` IDs. |
| `academy_id` | No | UUID of one of the student's connected academies; unknown or foreign academy returns `404 NOT_FOUND`. |
| `type` | No | `all` (default), `lessons`, `work`, or `notes`. Any other value returns `400 INVALID_REQUEST`. |

Duplicate or unknown query parameters return `400 INVALID_REQUEST`.

## Response (`200 OK`)

```json
{
  "query": "Essay",
  "scope": { "academy_id": null, "type": "all" },
  "academies": [
    { "id": "...", "name": "Atlas English", "slug": "atlas", "access": "active", "status": "ok" }
  ],
  "lessons": [
    {
      "kind": "unit",
      "id": "...",
      "academy_id": "...",
      "academy_name": "Atlas English",
      "title": "Essay structure",
      "artwork": { "id": "languages/open-book", "color": "#5B21B6" },
      "completed_count": 2,
      "total_count": 5
    },
    {
      "kind": "section",
      "id": "...",
      "unit_id": "...",
      "unit_title": "Essay structure",
      "academy_id": "...",
      "academy_name": "Atlas English",
      "title": "Drafting section",
      "artwork": { "id": "languages/open-book", "color": "#5B21B6" }
    },
    {
      "kind": "lesson",
      "id": "...",
      "academy_id": "...",
      "academy_name": "Atlas English",
      "title": "Planning an essay",
      "unit_id": "...",
      "unit_title": "Essay structure",
      "section_id": "...",
      "section_title": "Drafting section",
      "state": "resume",
      "lock_reason": null,
      "openable": true,
      "artwork": { "id": "languages/open-book", "color": "#5B21B6" }
    }
  ],
  "work": [
    {
      "kind": "assignment",
      "id": "...",
      "academy_id": "...",
      "academy_name": "Atlas English",
      "title": "Essay planning",
      "due_at": "2026-12-20T18:00:00Z",
      "submitted": false,
      "blocked_reason": null,
      "lesson_title": "Planning an essay"
    }
  ],
  "recent_units": [],
  "authorized": null,
  "truncated": false
}
```

### Matching and deduplication

- Top-level units are deduplicated once per `(academy_id, unit_id)` when their title matches `q`.
- Nested sections matching `q` are emitted once per `(academy_id, unit_id, section_id)` so clients can open the unit directly to that section.
- Individual lessons whose own titles match `q` are emitted separately alongside any matching unit.
- When `q` is empty, `recent_units` lists server-authorized recent units and `authorized` lists currently authorized `academy_id:item_id` keys (excluding revoked lessons and unavailable academies) so clients can filter local recently viewed history against current authority.
