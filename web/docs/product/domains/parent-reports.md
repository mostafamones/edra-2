# Edra — parent reports

Approved by the owner for the first parent release, 2026-12-04. Calculations are in [report metrics](report-metrics.md); WhatsApp updates are in [parent messages](messages.md). Notes are deferred from this release.

Parent reports give families a clear view of a student's participation and academic performance within one academy and academic year. Parents open a mobile-first web report from a private link. There are no parent accounts and no native parent app in this release.

## Report content

The report opens with the academy's icon and name, the student's name on one line, a recap of the most recent day with official activity (for example that day's class attendance, exam and assignment results), then **Latest activity** with earlier items: recently finalized attendance, finalized recovery of missed material, and announced results or corrections. Rows are ordered by their official event timestamps and show the session date or assessment title with the outcome.

Year-to-date figures follow: the mandatory attendance rate, exam average, assignment average and completed published lessons out of eligible published lessons. Online-only records omit attendance. The report shows the 20 most recent mandatory classes as status blocks and the 5 most recent classes as a list; parents can open older attendance history through an explicit action and hide it again.

Separate exam and assignment trends show individual dates, scores, maxima and percentages. Learning shows completion separately from access, as a concise summary with a breakdown on demand.

Only official information is shown: finalized attendance, announced results and published lesson completion. Draft attendance, private marks, unfinished attempts, staff-only information and message-provider diagnostics are excluded.

**Announcements** (subsequent extension, 2026-12-15): parent-targeted academy announcements for the report's annual record appear in their own compact section after Latest activity, only when there are any, with the five most recent and older ones on request. They are separate from official activity and metrics and change no calculation or ordering. The parent can react and opening marks it read for that report; the staff preview is read-only. See [announcements](announcements.md#parent-experience).

Replacement attendance shows how missed material was recovered while retaining the original absence and the mandatory attendance rate. Corrections update the report after attendance is finalized again or a revised result is announced; private edits do not change it.

## Layout

One column on phones; trend sections may share a row where space permits. The report reuses Edra typography, chart, disclosure and empty-state primitives. Chart values are also available as text, and chart interaction works with touch and keyboard. Older history stays behind an explicit action. The page has no horizontal overflow and no staff workspace links.

## Report links and permissions

Each secret link is bound to one academy, student and annual record, resolved again on every report or history request. A parent with several children holds separate links; one link never exposes siblings, other years or other academy records. Opening an old link never switches the report to a new annual record.

Every student whose report can open always has a link; it is generated automatically (owner decision, 2026-12-04). Owners, Head Admins and Admins copy and replace it from a small dialog on staff student details. Instructors cannot reveal or manage the link. Every staff role can preview: the preview opens the exact page the parent sees, in a new tab, with separate server authorization. The current link is recoverable only through authorized server actions.

- Replacing a link invalidates it immediately for subsequent requests and generates a new one. Replaced links stay invalid.
- Archiving the student or closing the academic year blocks access while retaining the record and link. Restoring the student into an open year reactivates the current unrevoked link.
- Student online suspension leaves the report available.
- Invalid or disabled links show one generic unavailable state.

Links are short: the root Edra address followed by /report/ and a 12-character code (owner decision, 2026-12-05). Report responses are private, non-cacheable and non-indexable. The short link redirects to the report with the code moved out of the path; beyond that first request, link secrets stay out of logs, analytics, referrers and persistent client caches.
