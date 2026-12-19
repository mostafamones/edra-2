# Student assignment editor fields and Written Work modes

Shared semantics for the assignment editor document and the Written Work response mode. Both the cookie web actions and the bearer student API use the same `public.assignment_student_command` database command, so these rules hold for every transport. Transport routes, envelopes and error mapping are described in [student work](student-work.md).

Migrations: `supabase/migrations/20261228120000_assignment_written_modes.sql` and `20261229120000_assignment_written_additive.sql` (text adds to files). Policy: [Student assessment policy](../product/domains/assessments.md#student-assessment-policy-for-web-and-mobile) and [Written Work files](../product/domains/assessments.md#written-work-files).

## Editor document

Returned by `claim`, `read` and `mode`. Answers stay keyed by question ID.

```jsonc
{
  "recordId": "uuid", "generation": 3, "version": 12, "leaseUntil": "2026-12-16T10:00:00Z", "scoringRevision": 1,
  "answers": { "<questionId>": "<choiceId> | text | null" },
  "parts": [{
    "id": "uuid", "title": "Part 1", "instructions": "",
    "kind": "online_questions | answer_sheet | file_upload",
    "responseMode": "typed | upload | null",   // authored scope, see below
    "mode": "files | text | null",             // Written Work only: the active response
    "points": "12.50",                         // authored part maximum, excluded questions omitted
    "questions": [{
      "id": "uuid", "number": 4, "excluded": false, "points": "2.50",
      "prompt": "…", "choices": [{ "id": "uuid", "position": 1, "label": "…" }]
    }]
  }],
  "files": [{ "id": "uuid", "partId": "uuid", "name": "scan.pdf", "size": 1234, "mime": "application/pdf", "state": "pending | complete" }]
}
```

- `number` is the authored position. Excluded questions stay in the list with `excluded: true`, `points: null`, an empty `prompt` and no choices, so clients keep original numbering and can show the excluded state. They cannot be answered (`question_excluded`) and do not count toward points, progress or submission checks.
- `points` are authored maxima only: decimal strings with two places. No awarded marks, keys, correctness or model answers are ever returned.
- Question Sheet (`online_questions`) questions carry the prompt and choice labels. Answer Sheet (`answer_sheet`) questions carry an empty prompt and empty labels; show the number and letters derived from `position` (1 = A). Never fabricate prompts.
- Written Work (`file_upload`) questions carry no choices. `responseMode` describes the authored scope: `upload` and legacy `typed` parts show authored prompts; `null` is separately supplied work, so prompts are empty and only the numbers are shown.

## Written Work mode

Every Written Work part has one mode, saved on the draft per part and returned as `mode`: `files` accepts files only; `text` accepts plain text **and** files. Text is additive: it never replaces the part's uploads.

- A fresh part opens in `files`. Legacy `typed` parts open in `text`. An existing draft reopens in its saved mode.
- In both modes the part accepts up to 20 files under the file policy.
- In `files` mode text saves for its questions accept only `null`.
- In `text` mode the part also accepts one plain-text answer of up to 10,000 characters per non-excluded question, saved with the ordinary `save` command and keyed by question ID.
- Only `mode` changes the mode. Clients show the text fields in `text` mode and confirm before leaving `text` with nonblank text.

### `mode` command

```json
{ "operation": "mode", "academyId": "uuid", "assignmentId": "uuid", "token": "uuid",
  "generation": 3, "version": 12, "key": "uuid", "partId": "uuid", "mode": "text", "discard": true }
```

- Fenced like `save`: current editor token and generation, and `version` must equal the draft version (`draft_conflict` otherwise). `key` is the idempotency key; an exact retry returns the original result, a changed payload under the same key fails with `idempotency_conflict`.
- Switching to `text` keeps every file of the part, including unfinished uploads, and never needs `discard`. Switching to `files` clears the part's saved text answers and keeps its files.
- When switching to `files` would remove nonblank text, `discard: true` is required; otherwise it fails with `discard_required` and changes nothing.
- Selecting the current mode changes nothing and returns the current document.
- Success returns the full editor document with the new `version`. Accepted files of a submission are never affected.
- `validation` covers an unknown part, a part that is not Written Work, an invalid mode, or switching to `text` without a non-excluded question. Even explicit discard cannot override this check.

### Submission

`submit` checks every Written Work part by its mode: `files` needs at least one accepted file (`files_required`); `text` needs nonblank text for at least one non-excluded question or at least one accepted file (`text_required`). Unfinished uploads fail with `uploads_pending`. The submission records each part's mode; its manifest contains the accepted files of every Written Work part, and its answers carry text only for `text` parts. Blank choices remain allowed. Submissions made before the additive change keep their recorded manifest and text.

## Staff marking

`list_assignment_received_files` returns `modes` (part ID to `files` or `text`) for accepted online work, `essays` with the submitted text of every `text` part keyed by question ID (`null` when unanswered), and `files` with every submitted file of any Written Work part. Submissions recorded before this change report `text` for legacy `typed` parts and `files` for other Written Work. Marking stays per question and manual; drafts are never shown to staff.

## Error codes added

| Code | Meaning |
| --- | --- |
| `text_required` | A `text` part has neither nonblank text nor an accepted file at submission. |
| `discard_required` | Switching to `files` would remove nonblank text and `discard` was not `true`. |
