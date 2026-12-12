# Assessment form

The create/edit form shared by assignments and exams. Change it here to change both types.

- `shell.tsx`: one mounted editor with a title, an outline, inline details and a floating Review sheet, automatic saving until work starts, and error and conflict handling. Modules pass fields, validation and a `commit` function.
- `load.tsx`, `edit.tsx`, `page.tsx`: loading the year, levels and groups; loading the entity to edit; the page frame and discard dialog.
- `basics.tsx`, `audience.tsx`: the description, audience dropdown and scheduling controls.
- `parts-list.tsx`, `review.tsx`, `part-frame.tsx`: the scrollable outline, Review sheet content and part settings dialog.
- `sheet/`: exam-specific additions to the part editor: the Question Sheet / Written Work types, readiness rules and the editor configuration.
- `draft-form.ts`: builds the resolver and the quiet autosave check from a module's field checks and draft schema.

A module keeps what is its own: field values and validation, labels and the audience count query.

# Assessment workspace and marking

The detail page and the marking sheet are shared the same way.

- `workspace/`: `page.tsx` loads the assessment and shows the loading, error and not-found states. `view.tsx` is the page itself: header (title, badge, facts, actions), the read-only and setup notices, and the Overview and Students tabs. `stats.tsx`, `parts.tsx`, `top.tsx` and `distribution.tsx` are the overview cards. `students.tsx` is the whole Students tab (search, filters, sorting, paging, announcing selected results); a type supplies the columns, the status filters and how announcing is run. `names.ts` describes an audience.
- `marking/`: the marking sheet. `sheet.tsx` finds a student by name or code and goes on to the next after a save; `student.tsx` opens one student from the list; `form.tsx` and `part.tsx` enter marks question by question (letters for choice questions, a mark for manual ones, keyboard driven), with fast part totals and excused adjustments where a type enables them. `draft.ts` holds the entry rules.

A type maps its own parts and a student's work onto `marking/types.ts` and says how a save is sent (assignments send marks and answers in one command; exams record physical work, then marks). Locked questions, notes under a question, and a confirmation before saving are slots, not forks.

# Part editor

`parts/` owns the active part. The outline receives its question rows and actions through portals. `editor.tsx` holds the type switcher, the question count with undo (Cmd/Ctrl+Z) and what is set aside when the type or count changes; `questions.tsx` lays the questions out as the type says: `pager.tsx` (one question at a time, numbered jumps), numbered rows with letter boxes, or `ranges.tsx` (marks shared by a range of entries). A type passes a `PartsConfig` (`parts/config.ts`): its part types and layouts, choice and question limits, blank questions, the text field (every type uses `images/field.tsx`, which takes pasted images). Exams build theirs with `sheet/config.tsx`.

# Question images

`images/` holds pasted question images for every type: `tokens.ts` (the `{{image:<id>}}` token, the 10-per-question cap), `context.tsx` (uploads and signed URLs; wrap a form or page in `ImagesProvider`), `field.tsx` (the editable field), `text.tsx` (stored text shown read-only) and the badge, frame and viewer. Files live in the private `assignment-images` bucket under `<academy_id>/<image_id>`; the database checks references and the cap for assignment and exam questions (migrations `20261007140000` and `20261017120000`).

# Student preview, thumbnails and fixtures

- `student-preview.tsx`: the header’s **Student preview** modal. The type supplies the page, built from student-facing data only (prompts, choice labels and positions; never keys, model answers or marks) and the student module's own components. It lays out at the browser's real viewport size and is scaled uniformly to fit, so wrapping, breakpoints and proportions match. Nothing starts an attempt, a timer, fullscreen or departure tracking, and choices made in the preview are not saved.
- `images/thumbs.tsx`: thumbnails under the prompt or choice that owns each image. Each opens the viewer; a loading one spins and a failed one shows the failure and retries on click. A failed upload is removed from the field with a toast.
- `fixture.ts`, `fixture-import.tsx`: development JSON fixtures (format `edra.assessment`, version 1, described in `fixture.ts`). A new Assignment or Exam form shows **Load fixture** only to an authorized developer in a registered synthetic academy (`useFixtureAccess`). The file is validated against the type, academy and year before anything changes; every problem is listed with its location, and unknown keys (including IDs from another environment), oversized files or missing references are rejected rather than ignored or truncated. Images upload first, then the draft is filled for review in the same editor. Saving uses the normal create path through `create_assignment_fixture` / `create_exam_fixture`, which also require a synthetic academy (`dev_runs`) and record JSON provenance on new bank entries; a retried save replays the same create. A fixture opens no exam window, attaches no lesson and records no work or results.
