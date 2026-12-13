# Teaching

Teaching replaces the Sessions tab. Its root is the approved landing screen: a calendar and the selected day's agenda. Session screens (roster, check-ins, scanner, late deadline, add attendee, finalization) are pushed on its stack unchanged, and the Start session glass button opens the existing searchable picker (planned today first, then other schedules; live schedules join).

| Part | Source | Behaviour |
| --- | --- | --- |
| Calendar | `GET /schedules` (all pages, `TimetableModel`) | Academy-local day (`time_zone`, `today`); Monday-start compact week; swipe down or tap the month title / handle for the month, swipe up or tap again for the week; arrows move by week or month; Today returns to the academy's day; dots for planned meetings (up to three) |
| Agenda, today | live sessions + recurring slots and one-off meetings | One timeline by academy wall time. Live sessions open directly. Unfinished planned meetings open the explicit start confirmation; a schedule that is already live joins it (the server returns the existing session). Finished meetings are dimmed and not actionable |
| Agenda, other days | recurring slots and one-off meetings | Listed only |

- Starting from the agenda uses `StartSessionModel` with `opens`: one Idempotency-Key per logical start, an uncertain answer shows a notice with Retry (same key), and the acknowledged session opens on Teaching. Schedules the server marks `can_start: false` are listed but not startable.
- Ownership: the timetable and live list commit only their newest load for the current academy selection; the screen is keyed by the selection, so the chosen day never carries to another academy. 401 signs the scope out, 403 revalidates academies, a failed refresh keeps the last timetable.

## API gaps

- No session history by date: past days can't show what happened (finalized, attendance counts), only what was planned.
- Schedules have no effective dates: a recurring slot is shown on every matching weekday, including outside the term.
- No per-session check-in counts in the live list, so the agenda shows no progress bar.
- Groups, schedule management and history views are deferred.

## Checks

`node --test src/features/teaching/*.test.ts src/app/*.test.ts`. Gestures, Dynamic Type, VoiceOver/TalkBack and devices need device validation.
