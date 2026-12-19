# Academic notes

Immutable staff notes about one student (annual record) or one session, over the web-owned [notes API](../../../../../web/docs/api/notes.openapi.yaml). Product rules: [workflows](../../../../docs/product/workflows.md#academic-notes--owner-decision-2026-12-19).

| File | Owns |
| --- | --- |
| `contract.ts` | `NoteDeps`, normalized `NoteStudent`, `StaffNote`, `NoteSeed`, the create body and limits |
| `api.ts` | Paths, snake_case decoding and `runNoteCall` (account/academy ownership, 401 sign-out, membership 403 revalidation) |
| `models.ts` | `NoteHistoryModel`, `NoteStudentSearch`, `NoteComposerModel` (validation, sharing reset, attachments, preview, idempotent save) and `noteEvents` |
| `present.ts` | Audience, subject and heading labels; `seedRecord`; `canStartNote` (never in the parent report preview) |
| `NoteComposer.tsx` | `NoteComposerSheet`: the full-screen composer with its student picker, shared `RecordPicker` and preview |
| `NoteHistory.tsx` | `NoteHistorySection`: a student's or session's notes with shared `RecordCard`s |

`EdraApp` owns one composer cover for the selected academy and passes `openNote(seed)` to entry points. The marking sheet renders its own cover from the sheet (`LocalNoteSheet`), so no second presentation starts from the root over a page sheet. Attachments use `createNoteRecordSource` in `features/records`; announcements and concerns sources are unchanged.

Checks: `node --test src/features/notes/notes.test.ts` covers decoding, paths, record filtering and paging, attachments, validation, sharing reset, session notes, save and share bodies, uncertain retry with the same key, definitive rejection, 401/403/stale academy, history paging and races, student search debounce/paging/races and the parent-preview exclusion. Native presentation, VoiceOver/TalkBack and device behavior are unverified here.
