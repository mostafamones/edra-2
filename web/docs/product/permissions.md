# Staff permissions

These are intended product permissions. Current source enforces the Owner, Head Admin, Admin and Instructor roles, and academy-scoped staff suspension, for the features that exist; rows for features not built yet remain intended rules.

| Action | Owner | Head Admin | Admin | Instructor |
|---|---|---|---|---|
| Academy closure/deletion; Head Admin appointment/role/suspension/removal | Yes | No | No | No |
| Manage Admins/Instructors | Yes | Yes | Instructor management only | No |
| Create student record and initial placement; edit contacts | Yes | Yes | Yes | Yes |
| Change existing placement/type; archive/restore/import/bulk placement | Yes | Yes | Yes | No |
| Manage offerings, years and groups | Yes | Yes | Yes | Read/use only |
| Recurring schedules | Yes | Yes | Yes | Read/use only |
| One-off schedules | Yes | Yes | Yes | Create/edit; archive own only |
| Start/end sessions; record/finalize/correct attendance | Yes | Yes | Yes | Yes |
| Record taught lessons before first attendance finalization | Yes | Yes | Yes | Yes |
| Archive/restore sessions in an open academic year | Yes | Yes | Yes | Read preserved history only |
| Prepare assessments; mark/announce complete results | Yes | Yes | Yes | Yes |
| Browse active question bank questions and use the assessment picker | Yes | Yes | Yes | Yes |
| Manage the question bank, including PDF imports, collections and archived questions | Yes | Yes | Yes | No |
| Apply/remove labels on assessments, including archived assessments and closed years | Yes | Yes | Yes | Yes |
| Create, rename, recolor and delete academy labels | Yes | Yes | Yes | No |
| Prepare/edit lessons, including working changes to published lessons | Yes | Yes | Yes | Own lessons only; may edit during review and submit changes |
| Review submitted lessons; publish working changes | Yes | Yes | Yes | No |
| Publish changes; archive/restore content (restores as draft) | Yes | Yes | Yes | No |
| Correct shared answer keys/exclude questions after work begins | Yes | Yes | Yes | No |
| Assignment submission availability/archive | Yes | Yes | Yes | No |
| Exam availability windows/archive | Yes | Yes | Yes | No |
| Inspect learning access; issue lesson-default grants and additional-time extensions | Yes | Yes | Yes | Yes |
| Generate/distribute lesson-access codes; inspect redemption | Yes | Yes | Yes | Yes |
| Inspect, copy, export and print existing academy coupon batches | Yes | Yes | Yes | Yes |
| Revoke learning access/unused codes | Yes | Yes | Yes | No |
| Suspend/restore student academy online access, individual/bulk, including unconnected, archived and closed-year records | Yes | Yes | Yes | No |
| Inspect student suspension state and latest change, including staff-only reason | Yes | Yes | Yes | Yes |
| Copy/replace parent report links | Yes | Yes | Yes | Preview only; no secret access |
| Notes | Manage | Manage | Manage | Create; manage own notes under sharing rules |
| Announcements: create, publish now, schedule | Yes | Yes | Yes | Within assigned announcement scope; no approval |
| Announcements to the entire academy or to staff | Yes | Yes | Yes | No |
| Edit drafts, correct, cancel schedules, withdraw announcements | Any author | Any author | Any author | Own only |
| Announcement recipient, read and reaction details | Academy | Academy | Academy | Own announcements |
| Assign instructor announcement scope | Yes | Yes | Yes | No |
| Create concern threads | Yes | Yes | Yes | No |
| Explicitly recover access to any concern | Yes | No | No | No |
| Read and participate in concern threads | Participant only | Participant only | Participant only | Participant only |
| Manage concern participants; settle/reopen concerns | Participant only | Participant only | Participant only | No |
| Attach academy records to concern messages | Participant only | Participant only | Participant only | Participant only |
| Change a formal concern's [concern records](domains/concerns.md#academy-records) | Participant only, ongoing | Participant only, ongoing | Participant only, ongoing | No |
| Delivery diagnostics/retries | Yes | Yes | Yes | Basic delivery outcome only |

Announcements follow the [announcement rules](domains/announcements.md#staff-permissions): an instructor publishes only to grades and groups management assigned for the open year, and an audience with anything outside that scope is rejected whole.

Concern actions follow the [concern-thread rules](domains/concerns.md): participant changes and conversation mutations require an ongoing concern; reopening requires a recorded reason. Access requires active academy membership and current participation, with explicit academy Owner recovery as the exception.

Role descriptions do not override domain conditions, year closure, tenant isolation, structure locks or academic history. Applying/removing labels on assessments is an explicit organizational-metadata exception to archived/closed-year read-only rules; global label changes update historical uses while preserving academic work and official results. Changing student manual suspension from archived or closed-year records is an explicit academy-profile access-management exception; it does not edit historical participation or reopen its year. Staff administration excludes self-role/self-removal changes. Read [academy](domains/academy.md), [students](domains/students.md), [teaching](domains/teaching.md), [learning](domains/learning.md), [labels](domains/labels.md), [assessments](domains/assessments.md) and [family](domains/family.md) for conditions.

Staff curriculum rows use the lesson’s existing ownership, draft-editing, review, archive and publication permissions. A private planned date is draft metadata. Scheduling publication requires manager authority. Student reads project eligible rows and their ancestors only.

The [question bank](domains/question-bank.md#assessment-questions-and-reuse) resolves or creates reusable questions as part of an authorized assessment save for any assessment author.
