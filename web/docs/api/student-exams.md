# Student exams for native clients

How the native student app reads an exam overview, starts or resumes the single timed attempt, holds the answering editor, saves and submits answers, reports departures, opens question images and reads the gated review. Product rules: [student assessment policy](../product/domains/assessments.md#student-assessment-policy-for-web-and-mobile). Transport, credentials and session handling are the same as [student onboarding](student-onboarding.md#transport-and-credentials). The exam list is `GET /work` in [student work](student-work.md#work-list). Source contract only; see [Deployment and gaps](#deployment-and-gaps).

All paths start with `/api/v1/student/academies/{academyId}/exams/{examId}`. As in [student work](student-work.md), **bodies and responses use camelCase**: the success body is the same student exam data the web portal uses, returned directly as the JSON body (no wrapper and no `ok` field). Errors use the normal envelope `{"error": {"code", "message", "request_id", "details"?}}`. Timestamps are ISO 8601 strings from the server clock; scores and points are decimal strings.

| Method and path | Body | Success body |
| --- | --- | --- |
| `GET …/exams/{examId}` | — | [`StudentExamOverview`](#overview) |
| `POST …/exams/{examId}/commands` | [command](#commands) | the operation's outcome |
| `POST …/exams/{examId}/images` | `{token, imageIds}` | [image outcome](#question-images) |
| `GET …/exams/{examId}/review` | — | [`StudentExamReview`](#review) |
| `POST …/exams/{examId}/review/images` | `{imageIds}` | [review image outcome](#review-images) |

Written Work file uploads for exams (`POST …/exams/{examId}/uploads`) are a separate contract: see [student exam uploads](student-exam-uploads.md). They use the same editor `token` and claim `generation` as the commands below.

## Authority

- Student bearer tokens only: `401 UNAUTHENTICATED`, `400 AMBIGUOUS_AUTHENTICATION` for bearer plus cookie, `403 STUDENT_ACCOUNT_REQUIRED` for staff accounts.
- Each call first checks that the academy is one of the caller's connected academies and can learn now. Anything else answers `404 NOT_FOUND` (not connected, malformed academy or exam id) or `403 LEARNING_UNAVAILABLE` with `details.reason` `suspended`, `not_started` or `no_current_year`.
- The database then derives the student and open-year annual record from the token and rechecks academy, year, suspension, audience, availability window, standalone or lesson access, the attempt and the editor claim on every call. Path ids only locate the exam. An editor token is never authority by itself, and flags from earlier reads grant nothing.
- Exams the caller cannot discover, of another academy or year, and unknown ids answer `404 NOT_FOUND`.
- No response contains answer keys, model answers, solution notes, marks, maxima per part, storage paths or service credentials before [review qualifies](#review). Question images use short-lived signed URLs.
- These handlers run the same trusted operations as the web portal's cookie actions; there is no separate native rule set.

## Overview

`GET …/exams/{examId}` returns `StudentExamOverview`. Reading never starts an attempt, claims the editor or moves a deadline. It may settle work that is already due (individual expiry or actual closure), so the result reflects the server's current truth.

```json
{
  "examId": "uuid", "title": "Unit 3 exam", "instructions": "Answer all questions.",
  "timeLimitMinutes": 45, "opensAt": "…", "closesAt": "…", "actualClosesAt": "…", "serverNow": "…",
  "phase": "open", "action": "start",
  "attempt": null, "submission": null, "result": null
}
```

- `closesAt` is the scheduled close: no new starts from then. `actualClosesAt` is the scheduled close plus the two-minute completion period; active attempts end at the earlier of their own deadline and actual closure.
- `phase` is the exam phase (`preparing`, `ready`, `scheduled`, `open`, `headroom` (completion period), `closed`, `archived`). `action` is the caller's server-derived entry state: `start`, `resume`, `submitted`, `not_yet_open`, `no_new_starts`, `ineligible` or `unavailable`. Offer Start only for `start` and Resume only for `resume`; both use the [`enter` command](#starting-and-resuming).
- `attempt` (or null): `startedAt`, `deadlineAt` (individual deadline, never extended), `cutoffAt` (earlier of `deadlineAt` and actual closure), `departureCount`, `finalizedAt`, `finalizationReason` (`submitted`, `timer`, `kicked`, `window_closed` or null) and `superseded` (true when competing physical work was accepted first).
- `submission` (or null): the accepted final work: `source` (`online` or `physical`), `reason` (as above, or `physical`), `submittedAt` and `processedAt`. Show this as the receipt.
- `result` (or null): the current official result, total only: `total`, `maxScore`, `publishedAt` (first publication), `corrected` and `correctedAt`. Show Awaiting result when `submission` is set and `result` is null. Never show per-part or per-question awarded marks.

Display the timer from `serverNow` and `cutoffAt`: compute the remaining time on the device clock from when the response arrived, not by comparing device time with `cutoffAt`.

## Commands

`POST …/exams/{examId}/commands` with a JSON body. `operation` selects the command; the academy and exam come from the path and must not be sent (`academyId` or `examId` in the body answers `400 INVALID_REQUEST`). Unknown operations, unknown fields and wrong field types are rejected with `400 INVALID_REQUEST`. Success is `200` with the operation's outcome directly.

| `operation` | Extra body fields | Success body |
| --- | --- | --- |
| `enter` | `token` (string or null) | `StudentExamEntry` |
| `claim` | `token` (string or null) | `StudentExamClaimOutcome` |
| `renew` | `token` | `StudentExamHeartbeatOutcome` |
| `read` | `token` | `StudentExamReadOutcome` |
| `save` | `token`, `generation`, `expectedVersion`, `key`, `answers` | `StudentExamSaveOutcome` |
| `submit` | `token`, `generation`, `expectedVersion`, `key` | `StudentExamSubmitOutcome` |
| `departure` | `token`, `generation`, `eventId`, `questionId` (UUID or null) | `StudentExamDepartureOutcome` |
| `release` | `token` | `StudentExamReleaseOutcome` |

Field rules: `token` is the 64-character lowercase hex editor token **issued by the server** in `enter` or `claim` (never generated by the client). `generation` is a positive integer and `expectedVersion` a non-negative integer, both from the latest outcome. `key` and `eventId` are UUIDs. `answers` is an array of 1–300 entries with distinct `questionId`s, each exactly `{"questionId": "uuid", "choiceId": "uuid" | null}` for a Question Sheet question or `{"questionId": "uuid", "text": "…" | null}` (up to 10,000 characters) for a Written Work question; `null` clears the answer.

Every outcome has a `kind`. Treat a `kind` you do not recognize as a reason to `read` again or reopen the overview.

### Shared shapes

- `StudentExamAttemptState`: the overview's `attempt` fields plus `id` and `answersVersion` (the acknowledged answers version for `expectedVersion`).
- `StudentExamBrief` (live attempt): `{serverNow, attempt: StudentExamAttemptState, excludedQuestionIds: [uuid]}`.
- `StudentExamTerminal` (finalized or superseded): `{accountId, serverNow, attempt: StudentExamAttemptState, submission: {source, reason, submittedAt} | null}`. On any terminal outcome stop editing and reopen the overview for the receipt and result.
- Editor lost: `{"kind": "editor_lost", "reason": "expired" | "replaced"}`. `expired` means the lease lapsed; call `claim` with the same token to try to reclaim. `replaced` means another device or tab holds the editor; show Exam open elsewhere with a status recheck. There is no takeover.
- Finalized: `{"kind": "finalized", "state": StudentExamTerminal}`.

### Starting and resuming

`enter` with `{"operation": "enter", "token": null}` starts the caller's single attempt, or resumes it with its original start, deadline and departure count, and claims the editor in the same transaction. Send the current token instead of null to recover after an app restart within the lease.

`StudentExamEntry`:

```json
{
  "attempt": StudentExamAttemptState,
  "active": true,
  "editor": { "status": "claimed", "token": "64 hex", "generation": 1, "expiresAt": "…", "heartbeatSeconds": 30, "leaseSeconds": 90 }
}
```

- `editor` is `{"status": "busy", "retryAfter": seconds}` when another editor holds a live lease (no question material is returned), or null when the attempt is no longer active (`active: false`; reopen the overview).
- The token is a credential for this attempt's editor only. To support restart recovery, keep it in memory or in platform secure storage scoped to the signed-in account and exam. Delete it on finalization, sign-out and account change. Never put it in logs, URLs, diagnostics or the pending-answer journal. A stored token never grants access by itself: the server rechecks the account and lease on every call. Starting is explicit: never call `enter` from a detail read or in the background.
- A refusal to start answers `409 EXAM_REFUSED` with `details.reason` `not_open`, `not_eligible`, `content_unavailable` or `source_conflict` (physical work was accepted first).

`claim` (`token` or null) reclaims the editor after the lease expired, returning `{"kind": "claimed", token, generation, expiresAt, heartbeatSeconds, leaseSeconds}` with a fresh `generation`, `{"kind": "busy", "retryAfter": seconds}` or Finalized.

### Reading and heartbeat

- `read` returns `{"kind": "state", "state": StudentExamAnswering}`, Editor lost or Finalized. Material is returned only to the current editor of an active attempt.
- `renew` every `heartbeatSeconds` while the exam is open: `{"kind": "renewed", "expiresAt": "…", "state": StudentExamBrief}`, Editor lost or Finalized. Apply `excludedQuestionIds` and the attempt timing from `state`.
- `release` ends this editor's lease when leaving the exam deliberately (best effort): `{"kind": "released"}`, Editor lost or Finalized. History is untouched.

`StudentExamAnswering`:

- `accountId`, `serverNow`, `title`, `instructions`, `attempt` (`StudentExamAttemptState`), `editor` (`{generation, expiresAt, heartbeatSeconds, leaseSeconds}`, no token).
- `parts`: `[{id, title, instructions, kind, questions}]` in authored order. `kind` is `question_sheet` or `written_work`.
- `questions`: `[{id, number, prompt, points, excluded, kind, partId, choices: [{id, label}]}]`. `number` is the original exam-wide number; exclusions never renumber. `points` is the authored question maximum as a decimal string (for example `"2.00"`), or null if none is authored. Excluded questions keep their number with `excluded: true` and do not count. Prompts and choice labels can contain image tokens `{{image:<uuid>}}`; sign them with [question images](#question-images). Choices never carry correctness.
- `excludedQuestionIds`, `answers` (question id → `{choiceId, text}`; only the caller's saved answers) and `departures` (`[{eventId, ordinal, questionId, outcome: "warned" | "kicked", nextQuestionId}]`).

### Saving

`save` stores a patch at the acknowledged `expectedVersion`:

| `kind` | Body | Client action |
| --- | --- | --- |
| `saved` | `answersVersion`, `replayed`, `state` (`StudentExamBrief`) | Mark the patch saved; use `answersVersion` next. |
| `conflict` | `answersVersion`, `state` | Another save won. `read` and reconcile before saving again. |
| `editor_lost` | `reason`, `acknowledgedVersion` (number or null) | A non-null version means this exact save was accepted before the editor was lost. |
| `finalized` | `state`, `acknowledged` | `acknowledged: true` means this save was accepted before finalization. Only accepted answers count. |

- `key` is the operation identity: create a new UUID for each logical save and reuse it, with the identical body, for every retry. An exact repeat replays the first outcome (`replayed: true`) and never writes twice. The same key with a different body answers `409 IDEMPOTENCY_CONFLICT`; `read` and save with a new key.
- Keep one save in flight. Show pending, saving, saved and failed states from acknowledgements, never from the request alone.
- `409 EXAM_REFUSED` with `unknown_question` or `question_excluded` means the patch named a question that is no longer answerable: `read` and drop it.

### Submitting

`submit` finally submits the saved answers at the acknowledged `expectedVersion`. Save any pending changes first.

| `kind` | Body | Meaning |
| --- | --- | --- |
| `submitted` | `replayed`, `state` (`StudentExamTerminal`) | This submission was accepted. Show the receipt. |
| `finalized` | `replayed`, `state` | The attempt was already finalized (timer, departures or closure). Show the actual receipt. |
| `source_conflict` | `replayed`, `state` | Physical work was accepted first. No online submission was made. |
| `conflict` | `answersVersion`, `state` (`StudentExamBrief`) | Answers changed since `expectedVersion`; `read`, then submit again. |
| `editor_lost` | `reason` | Reclaim or recheck the overview. |

`409 EXAM_REFUSED` with `uploads_pending` means a Written Work file upload of the attempt is still pending: finish or remove it, then submit again (use a new `key` if the body changed). Automatic finalization (timer, third departure, closure) never waits for pending files.

After a timeout or `5xx`, repeat exactly the same body and key. If the key is lost, the overview's `submission` is the truth. Never infer the outcome from a timeout or offer a second attempt.

### Departures

Report one counted departure (a deliberate app switch or minimize; see the product policy for exemptions) with `departure`, using a new `eventId` per departure and the question on screen (or null). Retries reuse the `eventId`; a repeat is counted once.

| `kind` | Body | Client action |
| --- | --- | --- |
| `warned` | `departure`, `state` (`StudentExamBrief`) | First or second departure: show the warning on return, move to `departure.nextQuestionId` when set, keep editing paused until explicit return. |
| `duplicate` | `departure`, `state` | Already counted; show the existing warning state. |
| `kicked` | `departure`, `state` (`StudentExamTerminal`) | Third departure: accepted answers were submitted. Show Attempt ended and the receipt. |
| `finalized` | `departure` (may be null), `state` (`StudentExamTerminal`) | The attempt had already ended. |
| `editor_lost` | `reason` | Not counted by this editor; reclaim or recheck. |

`departure` is `{eventId, ordinal (1–3), questionId, outcome: "warned" | "kicked", nextQuestionId}` or null. A connection failure alone is never a departure.

## Question images

`POST …/exams/{examId}/images` with `{"token": "<editor token>", "imageIds": ["<uuid>", …]}` (1–20 ids) signs images in the caller's active answering document only.

```json
{ "kind": "urls", "urls": { "<imageId>": "https://…" }, "expiresInSeconds": 60, "issuedAt": "…", "expiresAt": "…" }
```

- Or `{"kind": "editor_lost"}` / `{"kind": "finalized"}`, with no URLs.
- URLs last 60 seconds. Load them immediately and request again after expiry; do not cache or log them. Time the lifetime (`expiresAt − issuedAt`) on the device clock from when the request was sent.
- Ids not in the current document (excluded questions included), or whose object is missing, are omitted from `urls`. Show those images as unavailable.

## Review

`GET …/exams/{examId}/review` returns `StudentExamReview`. It never starts, claims or resets anything; it may settle due work like the overview.

```json
{ "status": "unavailable", "accountId": "uuid", "serverNow": "…", "reason": "awaiting_result" }
```

`reason` is `not_submitted` (no accepted final work), `awaiting_closure` (actual closure has not passed) or `awaiting_result` (closed, but the student's complete official result is not published). An unavailable review carries no questions, answers, keys, explanations or notes.

Review is available only when **all** hold, for online and physical work and for standalone and lesson-attached exams alike, together with current authority on every request:

1. the caller has qualifying accepted final work;
2. actual closure has passed (solutions are released at actual closure); and
3. the caller's complete official result has been published.

| Actual closure | Result published | Overview | Review |
| --- | --- | --- | --- |
| No | No | Receipt, Awaiting result | `awaiting_closure` |
| No | Yes | Official total | `awaiting_closure` |
| Yes | No | Receipt, Awaiting result | `awaiting_result` |
| Yes | Yes | Official total | `available` |

The same predicate gates [review images](#review-images) and the existing lesson answer material of attached exams.

```json
{
  "status": "available", "accountId": "uuid", "serverNow": "…", "source": "online", "notes": "Solution notes",
  "parts": [{ "id": "uuid", "title": "Part A", "instructions": "", "kind": "question_sheet", "questions": [StudentExamReviewQuestion] }]
}
```

`StudentExamReviewQuestion`: `id`, `number`, `prompt`, `excluded`, `kind`, `choices` (`[{id, label}]`), `answer`, `correctChoiceId` (Question Sheet only, else null) and `modelAnswer`. `answer` is the answer frozen in the accepted submission: `{"state": "choice", "choiceId"}`, `{"state": "text", "text"}`, `{"state": "blank"}` or `{"state": "paper_work"}` (physical Written Work has no transcription). Review never contains marks, maxima, per-question or per-part scores, feedback or revisions; the total stays in the overview. A later correction changes the overview's total and `correctedAt`; it is never a second attempt.

### Review images

`POST …/exams/{examId}/review/images` with `{"imageIds": ["<uuid>", …]}` (1–20 ids) signs images referenced by the qualified review (prompts, choices, model answers and notes). No editor token is used.

```json
{ "kind": "urls", "urls": { "<imageId>": "https://…" }, "expiresInSeconds": 60, "issuedAt": "…", "expiresAt": "…" }
```

Or `{"kind": "unavailable"}` when review does not qualify now (for example after revocation of authority or before publication). URL rules are the same as [question images](#question-images).

## Errors

| Error | Meaning |
| --- | --- |
| `400 INVALID_REQUEST` | Malformed body, unknown operation or field, path ids in the body, or a value out of range. Do not retry unchanged. |
| `401 UNAUTHENTICATED` | Missing, invalid or expired token, or a session the database no longer accepts. Reauthenticate. |
| `404 NOT_FOUND` | Academy not connected, malformed path id, or an exam the caller cannot see. Return to the list. |
| `403 LEARNING_UNAVAILABLE` | See [Authority](#authority). `details.reason: unavailable` means the database refused the student after the academy check (annual record or year changed). |
| `409 EXAM_REFUSED` | A domain refusal. `details.reason` is one of the [exam refusals](#exam-refusals); `message` is student-facing text. |
| `409 IDEMPOTENCY_CONFLICT` | The `key` was already used for a different save or submit. Read again and use a new key. |
| `429 THROTTLED` | Wait `Retry-After`. Overview and review use the read quota; commands and images use the write quota (the database also applies per-operation quotas). |
| `503 SERVICE_UNAVAILABLE` | Retry the same body and key. `details.reason: storage` means the server has no storage credential for signing images. |

### Exam refusals

`not_open`, `not_eligible`, `content_unavailable`, `source_conflict`, `unknown_question`, `question_excluded`, `uploads_pending` (submit only). Treat an unknown reason as a refusal and show `message`.

## Deployment and gaps

- Handlers: `src/modules/learning/exams.ts`; routes under `src/routes/api/v1/student/academies/$academyId/exams/`. Shared operations: `src/modules/exams/student/data.ts` and `src/modules/exams/student/images.ts`, which the cookie portal also uses with its cookie session. The cookie-only teardown endpoint `POST /api/student/exams/{examId}/departure` is unchanged and rejects bearer credentials.
- Database: the existing `get_my_exam_overview`, `enter_my_exam`, `claim_my_exam_editor`, `renew_my_exam_editor`, `release_my_exam_editor`, `get_my_exam_answering`, `save_my_exam_answers`, `submit_my_exam`, `record_my_exam_departure`, `authorize_my_exam_images`, `get_my_exam_review` and `authorize_my_exam_review_images`. Apply `supabase/migrations/20261230120000_exam_review_gate.sql` before deploying: it adds the published-result requirement to review, review images, attached answer material and the staff Solutions released stamp, and adds `points` to the answering document. Until it is applied, the answering document has no `points` (clients must accept null) and online review opens at actual closure without a published result.
- Image signing needs the server's Supabase service credential; without it image requests answer `503` with `details.reason: storage`.
- Not included here: Written Work file uploads (see [student exam uploads](student-exam-uploads.md)), solution videos and exporting work.
- Source contract only. Unit tests cover the handlers with mocked database and storage calls; SQL assertions run in the disposable CI database job. No deployment, hosted service or device verification is claimed.
