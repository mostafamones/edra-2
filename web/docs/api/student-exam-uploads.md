# Student exam uploads

Exam Written Work files for the student portal (cookie actions) and native clients (bearer). Source:
`src/modules/exams/uploads/`, bearer adapter `src/modules/learning/exam-uploads.ts`, migration
`supabase/migrations/20261230140000_exam_work_uploads.sql`, SQL suite `supabase/tests/exam_work_uploads.sql`.

## Rules

- Files belong to a Written Work part of the caller's single online attempt and add to its per-question text answers.
- Up to 20 live (pending or attached) files per part, 8 MB each: PDF, JPEG, PNG, WebP, HEIC or HEIF. The server reads the
  uploaded bytes back, checks their real type and registered size and attests their SHA-256 before a file can attach.
- Every command is fenced like answer saves: own active attempt, current editor token and claim generation, due work
  settled first, current placement for new or finished files. Any current editor of the attempt may finish or remove a
  file registered under an earlier generation.
- Registering a file locks the exam structure, like a saved answer.
- Any online acceptance (explicit, timer, window close, third departure) freezes the attempt's attached files into the
  accepted submission; accepted files are immutable. Pending files are never accepted. An explicit submission is
  refused with `uploads_pending` while any upload of the attempt is pending. Physical acceptance leaves online files
  as unaccepted history.
- Once an attempt is terminal (submitted, finalized, kicked, source conflict, or an overview that shows a submission), the
  shared exam operations used by both the portal and the bearer API delete its never-accepted objects (pending at
  finalization, removed, abandoned after 24 h) as a best effort. Accepted files are never reserved for deletion.
- Bytes live in the private `assignment-work` bucket at `<academy>/exams/<exam>/<record>/<uuid>`; clients have no
  Storage grants and never receive paths.

## Native: `POST /api/v1/student/academies/{academyId}/exams/{examId}/uploads`

Bearer student session; the connected-academy check runs first. One operation per body; unknown fields are rejected.

| Operation | Body | 200 body |
| --- | --- | --- |
| `list` | `token`, `generation` | `{ files: File[] }` |
| `register` | `token`, `generation`, `key` (UUID, also the Idempotency-Key), `partId`, `name`, `mime`, `size` | `{ fileId, url }` |
| `finish` | `token`, `generation`, `fileId` | `{ file: File }` |
| `remove` | `token`, `generation`, `fileId` | `{ fileId }` |

`File` is `{ id, partId, name, mime, size, state: "pending" | "complete", createdAt }`. After `register`, PUT the raw
bytes to `url` with the registered `Content-Type` and `x-upsert: false`, then `finish`. Retrying `register` with the
same key and payload returns the same file and a fresh URL; a changed payload is `IDEMPOTENCY_CONFLICT`. `finish` of an
attached file returns it; `remove` of a removed file of the attempt succeeds.

Refusals are `409 EXAM_REFUSED` with `details.reason`: `editor_lost` (reclaim the editor), `finalized` (show the
terminal state), `file_limit`, `file_unavailable` (not uploaded, wrong size or already removed: register again),
`unsupported_file` (bytes rejected and removed), `unknown_question` (not a Written Work part), `not_open`,
`not_eligible`, `content_unavailable`. Others: 400 `INVALID_REQUEST`, 401, 404, 409 `IDEMPOTENCY_CONFLICT`,
429 `THROTTLED`, 503 `SERVICE_UNAVAILABLE` (`details.reason: "storage"` when the server has no Storage credential).

## Web cookie actions

`@/modules/exams/uploads`: `listExamUploads`, `startExamUpload`, `finishExamUpload`, `removeExamUpload` take the same
fields plus `academyId` and `examId` and return `{ ok: true, data } | { ok: false, code, message, retryAfter? }`.
`beginPickerExemption`/`exemptFileInput`/`isPickerExempt` (`picker.ts`) let the departure monitor ignore signals while
the file chooser is open, with a 1.5 s grace after it closes and a 2-minute bound.

Staff (any active staff role, database-checked): `listExamReceivedFiles({ academyId, examId, recordId })` lists the files
frozen into the accepted online submission; `signExamReceivedFile({ academyId, fileId })` returns a 60-second private
link (non-previewable types download under their name).
