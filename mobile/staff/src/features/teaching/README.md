# Teaching

Teaching replaces the Sessions tab. Its root has an Agenda / Groups / Schedules / History switcher; Agenda is the approved landing screen: a calendar and the selected day's agenda. Session screens (roster, check-ins, scanner, late deadline, add attendee, finalization) are pushed on its stack unchanged, and the Start session glass button opens the existing searchable picker (planned today first, then other schedules; live schedules join).

| Part | Source | Behaviour |
| --- | --- | --- |
| Calendar | `GET /schedules` (all pages, `TimetableModel`) | Academy-local day (`time_zone`, `today`); Monday-start compact week; swipe down or tap the month title / handle for the month, swipe up or tap again for the week; arrows move by week or month; Today returns to the academy's day; dots for planned meetings (up to three) |
| Agenda, today | live sessions + recurring slots and one-off meetings | One timeline by academy wall time. Live sessions open directly. Unfinished planned meetings open the explicit start confirmation; a schedule that is already live joins it (the server returns the existing session). Finished meetings are dimmed and not actionable |
| Agenda, other days | recurring slots and one-off meetings | Listed only |

- Starting from the agenda uses `StartSessionModel` with `opens`: one Idempotency-Key per logical start, an uncertain answer shows a notice with Retry (same key), and the acknowledged session opens on Teaching. Schedules the server marks `can_start: false` are listed but not startable.
- Ownership: the timetable and live list commit only their newest load for the current academy selection; the screen is keyed by the selection, so the chosen day never carries to another academy. 401 signs the scope out, 403 revalidates academies, a failed refresh keeps the last timetable.

## Groups, Schedules and History

| View | Source | Behaviour |
| --- | --- | --- |
| Groups | `GET /groups` | Open-year groups by grade (academy order), search by name/grade/track, grade filter, meetings summary or Live, active enrollment against capacity with a meter. A group page (`GET /groups/{id}`) shows its schedules (each opens the schedule page) and its active roster searchable by name or code. Rows have no destination until the companion has a student page: `GroupScreen.onOpenStudent` is the integration point. Group management stays on the web. |
| Schedules | `GET /schedules?archive=all` (`Shell.directory`) | Weekly and one-off sections, search, Status / Type / Grade / Attendance filters, audience, times, location, Live. The schedule page lists meetings and offers Start (or Open live session) through the shared confirmation and start model, Edit when `can_edit`, Archive when `can_archive` and not live. The editor creates and edits through `POST`/`PATCH /schedules`: instructors create one-offs, managers either kind; mandatory is independent of the kind; the server re-checks every rule. Creation is not idempotent, so an unanswered create reloads the list and asks before anything is sent again. |
| History | `GET /sessions?state=ended` | Newest first by academy day with collapsible days, search (class, group, grade, track, starter), date presets and Unarchived / Archived / All. A row opens the existing session screen: draft and official counts, pending corrections, edits and finalization exactly as the server permits (archived sessions and closed years are read-only), the taught lessons (`GET /sessions/{id}/lessons`), and no scanner. |

Views mount under the Teaching root, so search, filters and scroll survive opening a group, schedule or session and coming back. Switching views starts each one fresh.

## Session screen

- Roster: a single tap opens the status picker and never writes; a double tap on a student who is not recorded marks Present when the sheet allows edits. VoiceOver/TalkBack get "Mark present" as an action. A summary line shows the official state and draft counts.
- Scanner: full-screen camera with the academy, session and checked-in count; every recognized code shows identity, code and current status with Dismiss and Confirm, and only Confirm writes (existing `ScannerModel` duplicate suppression and retry rules).
- Finalization review: official state, pending corrections (official → draft), draft counts, Mark rest absent for mandatory sessions with a counted confirmation (draft only), and stale-revision re-review.

## API gaps

- The agenda's past days still show only what was planned; History lists what happened.
- History rows don't carry the attendance publication state (draft, finalized, corrections pending): `list_past_sessions` doesn't return it, so the state shows on the session screen only.
- Schedules have no effective dates: a recurring slot is shown on every matching weekday, including outside the term.
- No per-session check-in counts in the live list, so the agenda shows no progress bar.
- Group create/edit, occurrence names and editing taught lessons remain web-only.

## Checks

`node --test src/features/teaching/*.test.ts src/app/*.test.ts`. Gestures, Dynamic Type, VoiceOver/TalkBack and devices need device validation.
