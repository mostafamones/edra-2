# Exam consolidation release

Product rules: [Exam consolidation](../product/domains/assessments.md#exam-consolidation--confirmed-2026-12-01). Implementation: [exams module](../../src/modules/exams/README.md#exam-consolidation). Branch `refactor/exam-consolidation`, based on `origin/main` at `0bf12859` (contains `81f0a03b`).

## Cutover sequence (per target)

1. Rerun `scripts/quiz-retirement/preflight.sql` read-only and record the source SHA, latest migration and classification.
   - `empty` or `unused`: continue.
   - `work_present`: stop. Obtain the owner's preservation decision; the retirement migration would abort anyway.
2. Apply `20261201120000_exam_consolidation_compat.sql` (additive). The deployed application keeps working: the old quiz pages still write quiz rows until step 4.
3. Deploy the application from this branch. It no longer offers or calls quiz authoring.
4. Apply `20261201130000_quiz_retirement.sql`. It converts unused quizzes, fences every quiz table, removes quiz from content commands and unschedules `edra-quiz-deadlines`. Active exam attempts are untouched.
5. Rerun the preflight. Expect the fence present, the worker inactive and the mapping row count equal to the converted count.

Steps 2 and 4 are routine, non-destructive migrations. No table, enum or function is dropped, and no exam, result or submission is rewritten.

## Recovery

Redeploy a compatible earlier application while keeping both migrations and all new exam work. An earlier application reaches quiz pages that are now fenced (`quiz_retired`); exams and assignments keep working. Never reverse conversion by deleting exams, results or accepted submissions. If quiz authoring must temporarily return, an owner-approved corrective migration would drop the fence triggers; the converted exams and mapping stay. Backup evidence for a target is the provider's point-in-time recovery for that project; record it at cutover.

## Evidence (2026-12-01)

- **Development target `edra-1`:** preflight at migration `20261201030000` classified `empty`. It found 0 quizzes, 0 quiz work/history rows in all 14 work tables, 0 labels, 0 attachments and 0 quiz references in unit drafts, working drafts, publication candidates or published revisions. `edra-quiz-deadlines` was active with 20,106 logged runs.
- **Dry runs:** both migrations were applied inside a rolled-back transaction on `edra-1`. They applied cleanly. A fixture conversion converted then skipped (rerun), kept 35 minutes and set a missing timer to 20, archived the sources, aborted on work, unscheduled the worker and fenced inserts. Nothing persisted.
- **Disposable CI database:** the full suite list plus `exam_consolidation` and concurrency R1 run on every push; see the PR checks for the current result.
- **Web:** lint (0 errors), typecheck, Vitest and build. See the commit records.

## Remaining release conditions

- Apply both migrations to each target in the order above, with recorded preflight output. Not yet applied anywhere at the time of writing.
- Regenerate database types from the CI artifact if the generated file drifts. Only `resolve_retired_quiz` changed the public schema, and it was added by hand.
- Signed-in hosted journeys on the development application:
  - staff: two-type Assessments list, legacy quiz URLs, content attach/create exam, prerequisites;
  - student: attached exam via unit, start/resume, fullscreen and departures, submission receipt, awaiting result, qualified answer video.

  These are not established by the source and CI checks.
- Non-Chromium browsers and real mobile hardware for fullscreen remain release gates, as for standalone exams.
- Physical removal of quiz tables, enums and functions requires a separate owner-approved destructive migration with a preservation plan.
