# Student exams

## Overview

Home, Lessons and [Work](work.md) open the same full-screen modal for the owning academy. Back returns to the originating Home, Lesson or Work screen. Opening the modal reads the [student exam overview](../../../web/docs/api/student-exams.md), not the staff exam or its key. Entry is explicit. After a temporary failure, retry uses the same server operation, which can only start or resume a single attempt. A busy editor offers a status check, never takeover. Resume preserves the server cutoff and departure count.

## Flow

The overview and receipt follow the Dec 15 prototype (`ExamSummary.tsx`): an illustrated exam hero with academy, title and status, icon-led hairline rows (time limit, start window or cutoff, attempts), instructions with the timer and departure policy, and a fixed Start or Resume. The receipt reuses the hero with the awaiting-result paper or the official percentage ring, the submission reason and time, the exam closure and the locked or available review, with Back pinned. Pull down to check status. A temporary refresh failure does not hide a confirmed receipt. `ExamScreen.tsx` observes `ExamFlow` and its `ExamSession`. The timer shows the remaining time against the server cutoff. `ExamQuestions.tsx` shows one question at a time. Selection stays on that question; Previous and Next skip exclusions without renumbering. Questions opens the part navigator. Flagged and unanswered shortcuts jump back to the editor. Tap a prompt or choice image to enlarge it. Review answers does not submit. Submit exam asks once, then freezes editing while pending work and the submission are reconciled.

Only acknowledged work counts. The pending journal is scoped to the account and attempt. A blank answer has no Saved label. An interrupted submission or expired attempt without a receipt stays unconfirmed. A confirmed receipt shows the submission reason and time. Awaiting result has no partial score. An official correction replaces the total and identifies the correction date. The read-only navigator requires a qualifying submission, actual closure, a published result and an available review response. Review images use the separate gated endpoint. Leaving the app closes the review; reopening requires another read.

## Written work

Type an answer per question and use **Upload** to add files, photos, camera captures or a scanned PDF to the whole written part. Adding text keeps the attachments. Retry failed uploads or remove incomplete files before submission. Only attached files count. The current editor token and generation apply to every [file command](../../../web/docs/api/student-exam-uploads.md); the preview uses only in-memory metadata and never transfers bytes.

## Wiring

`services.tsx` provides the authenticated `ExamsService` and creates a flow per modal. Production uses app-private pending journals and secure editor tokens. The account lifecycle clears both on sign-out or account change. The development scenario injects a separate in-memory service and stores; it does not reuse production credentials.

## Departures

The first two counted departures pause editing until **Return to exam**. The timer continues and the server chooses the next eligible question. A third departure ends the attempt for marking; it is not a score. A connection failure is not a departure. Required picker flows, system interruptions and lock behavior need native verification on each platform; a simulated warning does not verify lifecycle classification.

## Transport and state

`src/api/exams.ts` implements the [student exams API](../../../web/docs/api/student-exams.md). It restates the web student types, validates every response and maps errors with `examFailure`. A `409 EXAM_REFUSED` keeps the web code from `details.reason`, and its message comes from the server; an unknown reason is still a refusal. `save` and `submit` send their `key`, and `departure` sends its `eventId`, as the `Idempotency-Key`.

`ExamSession` (`src/features/exams/session.ts`) ports the web answering controller:

- One command is in flight at a time. An uncertain outcome is retried with the same body and key after backoff and `Retry-After`. `conflict`, `editor_lost` and exclusions trigger a fresh `read`. A draft changed elsewhere becomes a field conflict, which must be resolved before submitting.
- Each command carries the claim token and generation. A lost lease is reclaimed only when no other editor is live; otherwise the session blocks as busy and rechecks every 10 seconds or more.
- The countdown uses the server's `serverNow` and `cutoffAt` on a monotonic clock. The cutoff never moves later. At zero, editing freezes until the server reports the outcome.
- The journal (`exam-journal/` in app documents, one file per account and attempt) stores drafts, the immutable in-flight command, the submission intent and any undelivered departure. It never stores questions or tokens. Recovery replays the stored command unchanged. Finalization deletes the attempt's entry.
- The editor token is kept in the secure store per account and exam so `enter` can resume after a restart. It is cleared on finalization, sign-out and account change.
- `uploads_pending` on submit, or an attachments port that cannot flush, returns to the exam with a notice. Neither is retried automatically.
- When authority is refused (`forbidden`, `not_eligible`, academy, year or content unavailable), the questions are dropped from memory. When the account scope ends, the flow is revoked.

## Lifecycle classification

`src/features/exams/departures.ts` decides which absences count, and `ExamFlow` feeds it `AppState`:

- Only a move to `background` opens an absence. `inactive` alone never counts, including prompts, Control Center, the notification shade and Face ID.
- An absence is classified once, on return to `active`. Repeated or coalesced callbacks within it are one candidate. A crash or kill leaves no candidate.
- An absence is exempt while an app presentation is active, and for 2 seconds after it ends. This includes `flow.exempt(kind, run)` and registered sources such as the uploads picker (`services.exams.addPresentationSource`). Locks and calls reported by the [lifecycle module](../modules/edra-exam-lifecycle/README.md) are also exempt.
- An absence counts only with complete native evidence: the module observed it from the start, could have detected a lock, and saw neither a lock nor a call. Anything less leaves the absence unclassified, and it is never counted. That includes a missing module (an older client), a failed `begin` or `end`, a malformed result or no answer within 2 seconds.
- A counted absence records the question that was on screen when the app left. Delivery uses one episode at a time and keeps the same `eventId` on retries.
- While answering, the screen stays awake.

Platform limits, none verified on a device:

- iOS reports a lock only with a device passcode and only while the app runs. A short background task keeps the app alive for 12 seconds after it leaves, beyond the roughly 10-second protected-data delay. As a result, without a passcode, an iOS absence is never counted, and an absence shorter than about 12 seconds is not counted. Neither is an absence whose background task was refused. A passcode grace period ("Require passcode" later than immediately, possible only without Face ID or Touch ID) can hide a lock, so such a lock counts.
- On Android, `ACTION_SCREEN_OFF` reports locks. Android 14+ queues broadcasts for cached apps until they return; check on devices that the queued broadcast arrives before `endAbsence`.

## Development preview

Choose **Lessons preview → Dark → One academy → Work** (Puzzle Academy). If already dark, skip the appearance toggle. Filter by **Exam**. The in-memory service in `src/dev/previewExams.ts` uses the real flow with synthetic questions and a local graph. Re-enter the scenario to reset it.

- **To do → Motion exam**: start, enlarge the graph, flag Q1, skip excluded Q2, answer Q3, open written Q4 and review before submission.
- **Forces · departure warnings**: start and tap **Simulate departure**. Return after each warning, then simulate a third departure for the receipt.
- **Energy · interrupted submission**: submit once. The first acknowledgment is lost; status recovery finds the existing submission.
- **Waves · open elsewhere**: check the editor denial. **Reading exam** is not yet open.
- **Submitted**: compare **Optics · awaiting result**, **Light exam** and **Motion · corrected result → Review answers**.

Run `node --test src/dev/previewExams.test.ts` from `mobile/student` for the preview transitions. These checks do not establish device, signed storage, database or hosted API behavior.
