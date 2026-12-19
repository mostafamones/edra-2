# Student work: assignments and exam list for native clients

How the native student app lists assignments and exams, reads an assignment, claims or takes over the online editor, saves answers, uploads Written Work files, submits and recovers the receipt, and opens question images. Product rules: [student assessment policy](../product/domains/assessments.md#student-assessment-policy-for-web-and-mobile). Transport, credentials and session handling are the same as [student onboarding](student-onboarding.md#transport-and-credentials). Source contract only; see [Deployment and gaps](#deployment-and-gaps).

All paths start with `/api/v1/student/academies/{academyId}`. Unlike the other student APIs, **bodies and responses use camelCase**: they carry the same student data the web portal uses, unchanged. Errors use the normal envelope `{"error": {"code", "message", "request_id", "details"?}}`.

## Authority

- Student bearer tokens only: `401 UNAUTHENTICATED`, `400 AMBIGUOUS_AUTHENTICATION` for bearer plus cookie, `403 STUDENT_ACCOUNT_REQUIRED` for staff accounts.
- Each call first checks that the academy is one of the caller's connected academies and can learn now. Anything else answers `404 NOT_FOUND` (not connected, malformed id) or `403 LEARNING_UNAVAILABLE` with `details.reason` `suspended`, `not_started` or `no_current_year`.
- The database then derives the student and open-year annual record from the token and rechecks audience, closure, lesson entitlement, source and result locks and the editor claim on every call. Path ids only locate work. Flags from earlier reads grant nothing.
- No response contains storage paths, staff answer keys, marks, private notes or service credentials. Question images and uploads use short-lived signed URLs.

## Work list

`GET /work?page=1` (`page` 1–4000, default 1) returns one page of each list.

```json
{
  "assignments": [StudentAssignmentSummary],
  "exams": [StudentExamSummary],
  "hasMore": false
}
```

- Assignments: up to 25 per page, in the portal's order. Exams: up to 20 per page, resumable and open first, then upcoming, then history. `hasMore` is true when either list has another page; request `page + 1` and append each list.
- `StudentAssignmentSummary`: `id`, `title`, `dueAt` (ISO or null), `lesson` (`{id, title}` or null), `blockedReason` (see [blocked reasons](#blocked-reasons), null when editable), `canEdit`, `required`, `started`, `receipt` (`{submittedAt, late}` or null) and `result` (`{total, maxScore, feedback, publishedAt}` or null; totals are decimal strings).
- `StudentExamSummary`: `examId`, `title`, `timeLimitMinutes`, `opensAt`, `closesAt` (no new starts), `actualClosesAt`, `phase` and `action` (`start`, `resume`, `submitted`, `not_yet_open`, `no_new_starts`, `ineligible`, `unavailable`). Exam overview, answering and review endpoints are in [student exams](student-exams.md).

## Assignment detail

`GET /assignments/{assignmentId}` returns `StudentAssignment`: the summary fields plus `instructions` and `answerVideos` (`[{id, title}]`). Reading never creates a draft, selects a source or claims the editor. Show `receipt` and `result` after submission; editing is closed when `canEdit` is false.

## Commands

`POST /assignments/{assignmentId}/commands` with a JSON body. `operation` selects the command; the academy and assignment come from the path and must not be sent. Unknown fields are rejected with `400 INVALID_REQUEST`. Success is `200` with the operation's data directly.

| `operation` | Extra body fields | Response |
| --- | --- | --- |
| `claim` | `token`, `transfer?` | `EditorDocument`, or `{"busy": true}` |
| `renew` | `token` | `{leaseUntil, version}` |
| `read` | `token` | `EditorDocument` |
| `save` | `token`, `generation`, `key`, `version`, `answers` | `{version}` |
| `register` | `token`, `generation`, `key`, `partId`, `name`, `mime`, `size` | `{fileId, url}` |
| `finish` | `token`, `generation`, `key`, `fileId` | `EditorDocument` |
| `remove` | `token`, `generation`, `key`, `fileId` | `{fileId, state: "removed"}` |
| `submit` | `token`, `generation`, `key`, `version`, `scoringRevision` | `StudentAssignment` (with `receipt`) |
| `mode` | `token`, `generation`, `key`, `version`, `partId`, `mode`, `discard?` | `EditorDocument` |

Written Work response modes (`mode`), excluded questions, points and the full `EditorDocument` fields are specified in [student assignment editor fields](student-written.md); they apply here unchanged. New operations and refusal reasons of the shared command pass through this endpoint without a contract change.

Field rules: `token`, `key`, `partId` and `fileId` are UUIDs. `generation` is a positive integer and `version` a non-negative integer, both from the latest `EditorDocument` or command response. `answers` maps 1–300 question ids to a string (choice id or text, up to 10,000 characters) or `null` to clear. `name` is 1–250 characters. `mime` is one of `application/pdf`, `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`. `size` is 1–8,388,608 bytes.

### Editor ownership

- Create one random editor `token` per device editing session and keep it in memory for that assignment. `claim` creates the draft if needed and makes this token the editor, with a 90-second lease. The response's `generation` fences every write.
- `{"busy": true}` means another device or tab holds a live lease. Offer an explicit takeover; `claim` with `"transfer": true` then makes this token the editor and increments `generation`. The previous editor's next call fails with `editor_stale`.
- Send `renew` about every 30 seconds while the editor is open. `read` returns the current document for the same token without changing it (use it to resync after `draft_conflict`).
- `ASSIGNMENT_REFUSED` with reason `editor_stale` means the lease expired or another editor took over: stop editing and claim again, offering takeover.

`EditorDocument`: `recordId`, `generation`, `version`, `answers` (question id → string or null), `leaseUntil`, `scoringRevision`, `parts` and `files`. Each part has `id`, `title`, `instructions`, `kind` (`online_questions`, `answer_sheet`, `file_upload`), `responseMode` (`typed`, `upload` or null), `mode` (`files`, `text` or null; the active Written Work response), `points` (authored maximum as a decimal string) and `questions` (`[{id, number, excluded, points, prompt, choices: [{id, position, label}]}]`). Excluded questions keep their `number` with `excluded: true`, `points: null`, an empty prompt and no choices. Each file has `id`, `partId`, `name`, `size`, `mime` and `state` (`pending` or `complete`). Full field rules: [student assignment editor fields](student-written.md#editor-document). Question prompts can contain image tokens; sign them with [question images](#question-images).

### Saving and retries

- `key` is the operation identity: create a new UUID for each logical write and reuse it, with the identical body, for every retry of that write. An exact repeat replays the first result without writing twice. The same key with a different body, account or assignment answers `409 IDEMPOTENCY_CONFLICT`.
- `save` and `submit` must send the `version` last acknowledged. A different saved version answers `draft_conflict`; `read` again and reconcile before saving.
- Keep one save in flight. Show pending, saving, saved and failed states from the acknowledgement, never from the request alone.

### Written Work files

1. `register` creates a pending file and returns `url`, a single-use signed upload URL for a fresh object. Treat it as opaque: do not parse, log or store it.
2. Upload the bytes with `PUT {url}`, the file as the raw body, `Content-Type: {mime}` and `x-upsert: false`. A part holds at most 20 pending or complete files (`file_limit`).
3. `finish` with the `fileId`. The server reads the bytes, checks their actual type and size against the registration and accepts them. It returns the updated `EditorDocument`. Bytes that are not a supported PDF or photo answer `unsupported_file`; the file is removed. `file_unavailable` means the upload is missing, incomplete or from an older generation: remove it and upload again.
4. `remove` deletes a pending or complete file from the draft. Accepted files of submitted work are never deleted.

Scan-to-PDF and photo conversion happen on the device before `register`.

### Submission and receipt recovery

`submit` finalizes the draft at the acknowledged `version` and current `scoringRevision`. It returns the `StudentAssignment` with `receipt`. It refuses `uploads_pending` while any file is pending `files_required` when a `files` Written Work part has no accepted file, and `text_required` when a `text` part has neither nonblank text nor an accepted file. After a timeout or `5xx`, repeat exactly the same body and key: a submitted assignment replays the current overview with its receipt. If the key is lost, `GET /assignments/{assignmentId}` shows the receipt. Never infer the outcome from a timeout.

## Question images

`POST /assignments/{assignmentId}/images` with `{"token": "<editor token>", "imageIds": ["<uuid>", …]}` (1–20 distinct ids) signs images in the caller's current editing document only.

```json
{ "urls": { "<imageId>": "https://…" }, "issuedAt": "2026-12-16T09:59:00.000Z", "expiresAt": "2026-12-16T10:00:00.000Z" }
```

- URLs last 60 seconds. Load them immediately and request again when reopening or enlarging after expiry. Do not cache the URLs.
- `issuedAt` and `expiresAt` are server times. Device clocks may be skewed: time the lifetime (`expiresAt − issuedAt`) on the device clock from when the request was sent, rather than comparing `expiresAt` with the device's current time.
- Ids that are not in the current document, or whose object is missing, are omitted from `urls`. Show those images as unavailable.

## Errors

| Error | Meaning |
| --- | --- |
| `400 INVALID_REQUEST` | Malformed body, unknown field, wrong field type or a refused value. Do not retry unchanged. |
| `404 NOT_FOUND` | Academy not connected, malformed path id or an assignment the caller cannot see. Return to the list. |
| `403 LEARNING_UNAVAILABLE` | See [Authority](#authority). `details.reason: unavailable` means the database refused the student after the academy check, for example because the annual record changed. |
| `409 ASSIGNMENT_REFUSED` | A domain refusal. `details.reason` is one of the [command refusals](#command-refusals) or [blocked reasons](#blocked-reasons). `message` is student-facing text. |
| `409 IDEMPOTENCY_CONFLICT` | The `key` was already used for a different body. Read the editor again and save with a new key. |
| `429 THROTTLED` | Wait `Retry-After`. Reads use the read quota; commands and images use the write quota. |
| `503 SERVICE_UNAVAILABLE` | Retry with the same body and key. `details.reason: storage` means the server has no file storage credential for `register`, `finish` or images. |

### Command refusals

`editor_stale`, `draft_conflict`, `question_excluded` (reload the document), `file_limit`, `file_unavailable`, `files_required`, `text_required`, `discard_required`, `uploads_pending`, `unsupported_file`. Treat an unknown reason as a refusal and show `message`.

### Blocked reasons

`submitted`, `result_announced`, `assignment_closed`, `online_unavailable`, `not_recipient`, `in_person_disabled`, `entitlement_required`. Keep the draft visible read-only; reread the detail for the current state.

## Deployment and gaps

- Handlers: `src/modules/learning/work.ts`. Shared operations: `src/modules/assignments/student/data.ts` and `listMyExams` in `src/modules/exams/student/data.ts`, which the cookie portal also uses with its cookie session. Database: the existing `list_my_assignments`, `get_my_assignment`, `assignment_student_command`, `attest_assignment_upload`, `assignment_file_cleanup`, `authorize_my_assignment_images` and `list_my_exams`. Apply `supabase/migrations/20261228120000_assignment_written_modes.sql` before deploying these handlers; see [Written Work](student-written.md).
- Uploads, upload acceptance and image signing need the server's Supabase service credential; without it these answer `503` with `details.reason: storage`.
- Not included: assignment answer-video playback; reading or downloading previously accepted files.
- Source contract only. Unit tests cover the handlers with mocked database and storage calls. No deployment, hosted service or device verification is claimed.
