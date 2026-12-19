# Student Results for native clients

`GET /api/v1/student/results` reads the signed-in student's current academic-year assessment records. It uses the [student bearer session](student-home.md), including the staff-account exclusion, and returns snake_case JSON with `Cache-Control: no-store`. `OPTIONS` supports preflight.

| Query parameter | Values |
| --- | --- |
| `academy_id` | Optional UUID of a connected academy. Omit for All academies. |
| `period` | `30_days` (default), `90_days`, or `academic_year`. |
| `kind` | Optional `assignment` or `exam`. Omit for both. |

A selected academy without a current record returns `no_current_year` and an empty result. An unconnected academy returns `404 NOT_FOUND`. Unknown, duplicate or invalid parameters return `400 INVALID_REQUEST`. Authentication and quota failures use the shared student API envelope. An unreadable database snapshot returns `503 SERVICE_UNAVAILABLE`.

## Response

```json
{
  "scope": { "academy_id": null, "period": "30_days", "kind": null },
  "time_zone": "Africa/Cairo",
  "window": { "from": "2026-11-16", "through": "2026-12-15" },
  "academies": [
    { "id": "00000000-0000-4000-8000-0000000000a1", "name": "Newton Academy", "access": "active" }
  ],
  "summary": { "count": 1, "average_percent": 80 },
  "items": [
    {
      "id": "00000000-0000-4000-8000-0000000000b9",
      "academy_id": "00000000-0000-4000-8000-0000000000a1",
      "kind": "exam",
      "title": "Light exam",
      "status": "published",
      "date": "2026-12-15",
      "submitted_at": "2026-12-15T06:00:00Z",
      "published_at": "2026-12-15T07:00:00Z",
      "corrected_at": null,
      "total": "8.00",
      "max_score": "10.00",
      "percentage": 80,
      "feedback": null,
      "open_work": true,
      "review": "locked"
    }
  ]
}
```

- The rolling windows count Cairo calendar days including today. Academic year reads each connected academy's own open annual record. Its displayed window begins at the earliest applicable year start or the earliest matching record if it predates the start. `from` can be null when no academy has an applicable record.
- Each published item uses the portal's latest official revision. `date` and `published_at` date the first publication. `corrected_at` identifies the latest announced correction. The item counts and plots once. `total` and `max_score` are decimal strings.
- The API calculates the mean of individual published percentages with equal weight, rounding the final mean to a whole percent. Individual plot values retain their fractional precision. An empty published set has count 0 and a null average. Confirmed pending submissions use `status: "pending"`, `submitted_at` and a null percentage. They have no total, publication, correction or feedback fields and are excluded from both aggregates.
- `review` is `not_applicable` for assignments. For exams it is `released` only with qualifying accepted work, current linked-content access if attached, actual exam closure and an official publication. It is `locked` while an otherwise accessible exam awaits closure or marking and `unavailable` when the exam destination is unavailable.
- The existing [assignment](student-work.md) and [exam](student-exams.md) endpoints recheck access on entry and every protected operation. `open_work` describes eligibility at the time Results reads its snapshot. A pending physical assignment stays in Results because there is no read-only native Work receipt for it.
- A suspended academy serves only official current-year records. It withholds pending work, submission details and Work/review links. Other academies retain their own access. Exam feedback and materials, private marking data, and staff reasons are absent. Assignment feedback, where present, is from the announced revision.

The database change is `20261231120000_student_results.sql`. The bearer endpoint and migration must both be deployed before an installed app can use the live path. Verify database authority and fixtures with the disposable `student_results` suite.
