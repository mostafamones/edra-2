# Announcements

Product authority: [announcements](../../../docs/product/domains/announcements.md). Bearer contract:
[announcements OpenAPI](../../../docs/api/announcements.openapi.yaml). Schema: `supabase/migrations/20261223120000_announcements.sql` (list search: `20261223140000_announcement_list_search.sql`; list cards: `20261224120000_announcement_list_cards.sql`; records and publication holds:
`20261224150000_announcement_records.sql`, one record: `20261224160000_announcement_single_record.sql`);
developer CLI operations: `20261223130000_dev_announcements.sql`.

## Data and authority

- `announcements` (lifecycle draft → scheduled → published → withdrawn, plus `failed` with a `failure` reason; frozen
  recipient counts; an optional publication hold, `publish_on_*`, naming one attached lesson or assessment that is not
  released yet; the legacy linked-class columns are no longer written), `announcement_records` (at most one referenced
  session, schedule, lesson, assignment or exam with the label saved for recipients; staff read them live through
  the concern record projection), `announcement_targets` (the selected audience, labelled; ids are checked against the
  academy and year when saved), `announcement_recipients` (one row per announcement × kind × student record / parent
  report (record) / staff account, created only in the publication transaction; only `read_at` may change, forward),
  `announcement_reactions` (one per recipient, only while published), `announcement_revisions` (previous published text,
  append-only) and `announcement_scopes` (instructor grades/groups per open year; cascades with the membership).
- No API role has table grants. Every read and write is a `SECURITY DEFINER` function that rechecks the caller
  (`edra_private.announcement_caller`: session, active membership, role) and the target's academy. History triggers stop
  deleting or re-shaping published announcements, targets and recipients.
- Publication (`edra_private.announcement_publish`) locks the announcement, share-locks the open year, runs
  `announcement_check` (author and publisher active; staff mode and academy-wide only for management; instructor scope
  covers every grade, group and resolved student), resolves `announcement_audience` from current data with each domain's
  rule (placement; session expected roster; schedule roster rule; `assignment_roster`; `exam_audience_records`),
  share-locks the resolved records and inserts the frozen recipients in the same transaction. Zero recipients fails.
- Recipients read through `list_my_announcements`/`open_my_announcement` (the caller's current open-year, unarchived
  record via `my_current_record`), `list_parent_announcements`/`open_parent_announcement` (the report link resolved by
  `parent_report_record` on every call) and `get_staff_parent_announcement` (staff preview: read-only, never marks read).
  Their projection has aggregate reactions and the viewer's own only. Reaction identities: `list_announcement_reactors`
  for the author, management and staff recipients of a staff announcement.
- Scheduled publication: `run_due_announcements(limit)` (service role) first turns held drafts whose record is now
  released (`announcement_record_released`) into schedules due now, as the account that saved them, deletes withdrawn
  announcements 5 minutes after withdrawal (`20261224170000_announcement_withdrawn_purge.sql`; the history guards allow it
  only for the announcement being purged), then claims due rows with `for update skip locked` and
  publishes each in a subtransaction as the account that scheduled it; a refusal marks it `failed` with the reason, an
  unexpected error leaves it for the next run. The Worker cron (`src/server.ts`, every minute) calls
  `scheduled.server.ts` beside the notification and parent message dispatchers; each is independent.
- Notifications: announcements use their recipient rows as inbox and unread state and create no `notifications` rows
  (that table is concern-specific); concern notification delivery is untouched. Browser push for announcements is not
  implemented.

## Code

- `server.ts`: domain operations (validated input, run as the cookie or bearer caller), shared by `actions.ts` (one
  declared server function per operation), `v1.ts` (bearer API) and the developer CLI (`modules/development/cli`).
  `student.server.ts` reads the student's connected academies; `scheduled.server.ts` is the cron entry.
- Components: `page.tsx` (staff list: header icon switch for Sent, Drafts and Received; search, status filter and New), `card.tsx` (preview card with hover
  Edit/Delete or Withdraw, read progress and reactions), `composer.tsx`, `audience.tsx`, `scope-dialog.tsx` (Team → Announcement audience), `note.tsx`/`note-dialog.tsx` (the shared-note
  recipient presentation), `student-inbox.tsx` (`/learn/notifications`), `parent-section.tsx` (parent report and staff
  preview), `reactions.tsx`, `class-row.tsx`, `prefill.ts` (`composeHref` for session and calendar actions).
- Query keys are scoped by account and academy (`announcementKeys`); parent and opened-note reads use `gcTime: 0` and
  are never persisted.

## Verification

- Vitest: `validation.test.ts`, `v1.test.ts`, `components/reactions.test.tsx`; navigation, API method and developer
  CLI catalogue tests were updated for the new routes and operations.
- SQL (disposable CI database only): `supabase/tests/announcements.sql` (grants, authority and scope, audience resolution
  and deduplication, frozen recipients, lifecycle, scheduling with revoked scope, corrections, withdrawal, reactions and
  privacy shapes, student/parent/preview access, replaced links) and `concurrency.sh` AN1–AN2 (overlapping cron runs
  publish once; a cancellation racing the cron leaves a draft). These have not run locally.
- Not verified: hosted cron execution, real browsers on deployed hosts, visual review in both themes and widths.

Types: the announcement RPC entries in `src/lib/supabase/database.types.ts` are provisional handwritten signatures until
the next CI `database-types` artifact replaces them.
