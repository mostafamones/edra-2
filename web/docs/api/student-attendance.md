# Student Attendance for native clients

`GET /api/v1/student/attendance` uses the [Student Home bearer session](student-home.md#transport-and-credentials). It serves a student's own in-person attendance for the open academic year in each connected academy. Attendance, replacement links, and official make-up coverage remain available during that academy's suspension.

## History

| Query field | Value |
| --- | --- |
| `academy_id` | Connected academy UUID. Omit for All academies. |
| `period` | `30_days` (default), `90_days`, or `academic_year`. The rolling periods include today and the previous 29 or 89 calendar days in Africa/Cairo, within each academy's open year. |

The response includes the selected `academy_id` (null for All academies), `period`, `time_zone` (`Africa/Cairo`), server-calculated `summary`, and `items` sorted newest first.

- `summary` contains `attended`, `expected`, integer percentage `rate`, and `counts` for `present`, `late`, `absent`, and `excused`. The mandatory rate is Present plus Late divided by Present, Late and Absent for expected students in mandatory classes. Optional and unexpected attendance, Excused, Unknown, drafts and archived sessions are excluded from this rate. If the denominator is zero, `rate` is null. The status counts, class history and chronological timeline include each displayed finalized mark, including optional and excused marks.
- Each item includes `academy_id`, `session_id`, `title`, `starts_at`, `status`, `mandatory`, and `expected` (expected roster origin). `replacement_for` contains the dates of original absences this class officially covered. `made_up` flags an original class with recorded coverage. The original mark remains Absent and the replacement keeps its independently recorded mark. Status filters operate on these official marks and leave the period's overall totals intact.
- A connected academy with no current in-person record contributes no items. When a participating academy's read fails, the API returns 503 so partial totals are never displayed as complete.

## Class detail

Send `academy_id` and exactly one of `session_id` (started or historical class) and `schedule_id` (planned class). For a planned class, forward Home's ISO `starts_at` to resolve that exact occurrence. With only a schedule ID the server resolves the next occurrence in the Home lookahead. Class detail follows the caller's own roster or authorized plans and is available across history periods.

The response contains `academy_id`, `time_zone`, and `detail`:

| Field | Meaning |
| --- | --- |
| `session_id`, `schedule_id` | One UUID and one null. |
| `title`, `starts_at`, `ends_at`, `location`, `mandatory` | Class facts. The end and location can be null. |
| `state`, `status` | `planned`, `live`, or `ended`; finalized mark or null. |
| `related` | Current official replacement relationships. Each entry has `session_id`, `title`, `starts_at`, `status`, and `relationship` (`original` or `replacement`). |
| `materials` | Class material in recorded order. Each entry has `title`, `made_up`, and optional destination `lesson` (`id`, `title`, nullable `unit_id`) or null. An original absence uses the recorded coverage to distinguish made-up and still-missed material. |

For suspended or otherwise restricted learners, the API keeps finalized marks and official replacement links, and includes only the original class material names needed to explain official make-up coverage. It withholds lesson destinations, plans, draft marks, and unpublished class material. A lesson link requires current access, publication, and a satisfied lesson-order gate. Opening it goes through the normal lesson endpoint, which rechecks access. The API does not expose staff notes, reasons, actor names, other students or earlier years.

Malformed or ambiguous targets return `400 INVALID_REQUEST`. A foreign academy, inaccessible class, or class excluded by archival returns `404 NOT_FOUND`. Use the usual Home auth, throttling and no-store behavior. There are no writes.

## Verification

This is a source contract. The target database needs migration `20261231130000_student_attendance.sql`. The SQL fixture runs in the disposable GitHub Actions database job. The native synthetic preview does not require the API or hosted data.
