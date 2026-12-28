# Developer data CLI

Targeted, persisted edits to registered synthetic academies in the configured cloud development project, through the running local Edra app. One sign-in may cover several of your own ready academies; each command acts in one of them. Product rules: [Agent data editing](../product/domains/development-tools.md#agent-data-editing). To browse and act in the app as generated identities, use the [local agent CLI](dev-agent-cli.md).

**Writes need an explicit owner request.** An agent runs a writing command (any `call` with `--apply`, any `script` with `--apply`) only when the owner asked for that change, and keeps it to the requested scope. Reads, previews and dry runs are always allowed.

When the owner asks to remake a scenario on existing synthetic records, use a named override to replace that fixture state in place. Keep the existing record IDs.

## How it works

- `npm run dev:data -- login` opens Edra in the browser. You sign in with your own account (an allowlisted developer) and select one or more of your registered, ready synthetic academies (up to 20). The browser returns a single-use code to `http://127.0.0.1:51234/callback`. The CLI redeems it with its PKCE verifier (S256) for an opaque token. If the browser runs on a different machine, forward its local port `51234` to `127.0.0.1:51234` on the CLI host before starting `login --no-open`.
- The token is stored only in `~/.config/edra/dev-data-cli.json` (`$XDG_CONFIG_HOME/edra/…`), mode `0600`. It is never printed, passed as an argument or read from the environment. The server keeps your access token sealed; browser cookies, refresh tokens and database keys never reach the terminal.
- A grant lasts at most an hour and never longer than the browser session's current access token. On **every** request the server rechecks: the grant is unrevoked and unexpired, your Auth session still exists, you are still allowlisted (`EDRA_DEV_DEVELOPER_IDS` and the registry) and not a generated account, the selected academy's run is ready, yours, and in the configured project (`EDRA_DEV_PROJECT_REF`). Logging out, signing out of that browser session or removing developer access ends the grant for every academy. Ordinary academy owners and generated preview identities cannot obtain one.
- **Several academies.** A multi-academy grant is one token with one server-side grant row per academy, each holding its own sealed copy of the access token. Each request names its academy (the CLI sends your selected default, or `--academy`); with a single academy no name is needed. The server resolves the name only among the grant's live academies, checks that academy's row on its own and runs the command and every target check in that academy and run, exactly as for a single-academy grant. An academy whose run stops being ready drops out of `academies` while the others keep working; a name the grant does not cover is refused (`academy_unavailable`), never resolved to another academy. Idempotency keys are per academy: a key used in one academy is refused in another (`idempotency_conflict`).
- The surface exists only when Developer mode is configured (non-production, `EDRA_DEV_MODE_ENABLED=true`, matching project, service key and encryption key) **and** the staff origin is the local `http://app.edra.localhost:300x` app. Tunnel hosts and deployments return 404.
- The CLI sends typed operations only. Every operation checks that each student is a registered synthetic student of the selected run and every assessment or lesson belongs to its academy. There is no operation that accepts SQL, code or table names.

## Prerequisites

- `web/.env.local` with the Developer mode configuration (see [development tools](../product/domains/development-tools.md#developer-mode)) and your account in `EDRA_DEV_DEVELOPER_IDS`.
- A registered ready synthetic run (`npm run dev:academy -- inspect …`) and the repository migrations applied to the development project.
- The local app running: `npm run dev` (from `web/`).

## Commands

Run from `web/`. Output is JSON on stdout; messages go to stderr. Exit codes: `0` ok, `1` refused by Edra, `2` usage, `3` sign-in needed, `4` Edra unreachable.

| Command | Writes | Purpose |
| --- | --- | --- |
| `login [--origin http://app.edra.localhost:3000] [--no-open]` | grant only | Browser sign-in; select one or more academies. The first one selected becomes the default. With `--no-open`, open the printed URL yourself. |
| `logout` | grant only | Revoke the grant (every academy) and delete the local credential. |
| `academies [--academy SLUG]` | no | The academies the grant still covers and the selected default. |
| `use <slug>` | no | Make another granted academy the default for later commands (checked with the server first). |
| `status [--academy SLUG]` | no | Selected academy, run, project, open year, levels, your staff role, grant expiry, and every granted academy (`academies`). |
| `commands [--origin URL]` | no | The operation catalogue: name, whether it writes, description and JSON Schema input. Works before login. |
| `call <operation> [--input JSON \| --input-file F] [--apply] [--academy SLUG]` | if the operation writes | Run one operation in the selected academy (or `--academy`). Writes are refused without `--apply`. |
| `scripts` | no | List the repository data scripts. |
| `script <name \| path.mjs> [--param name=value …] [--apply] [--invocation UUID] [--academy SLUG]` | with `--apply` | Run a data script; every call of the run acts in that one academy. Without `--apply` writes are previewed or listed, not sent. |

### Operations

`npm run dev:data -- commands` is authoritative (the server publishes it, so new operations appear without a CLI change). Current set:

| Operation | Writes | Path |
| --- | --- | --- |
| `context`, `students`, `groups`, `assignments`, `assignment`, `marks`, `exams`, `exam`, `exam.student`, `lessons`, `progress`, `progress.activity` | no | Domain reads as you (staff RLS). `students` lists registered synthetic students with `studentRecordId` (and `shared`/`academies` for multi-academy students). `groups` lists active open-year groups and tracks. `progress` is the staff student-learning read and `progress.activity` reads the Online Timeline. |
| `shared-student.preview` / `shared-student.link` | link | Link a registered primary synthetic student from another academy covered by the same multi-academy grant into the selected academy, creating their academy student profile, open-year annual record and shared registry row in one transaction. |
| `marks.save` | yes | Assignments domain `saveMarks` as you: expected version, idempotency `key`, private marking. Reports `workRecorded`. A part mark that would replace question-level answers is refused with `replaces_answers` unless `replaceAnswers: true`. |
| `assignment.create` | yes | Assignments domain create as you; `assignmentId` is the create identity, reuse it on retry. |
| `assignment.work` | yes | Assignments domain `recordWork` as you (expected version). |
| `fixture.preview` / `fixture.apply` | apply | Named historical paper-exam fixtures (below). |
| `lesson.preview` / `lesson.create` | create | Published synthetic lesson with placeholder explanation videos and attached assignments of its level, created as the loader creates library lessons, recorded as published by you. |
| `concerns`, `concern.records`, `records.search` | no | Concerns domain reads as you: your ongoing concerns (Staff room first; `concernRecords` marks formal concerns), a concern's linked records and the records on its newest messages, and picker search for one kind. Records resolve for you; an unavailable one has `label: null`. |
| `concern.message` | yes | Concerns domain send as you: a message with up to 10 records (`{kind, id}`) and optional text in a concern you take part in. `key` is the message ID, so a retry returns the original message. Concern records themselves change only through concern settings in Edra (participating Owner, Head Admin or Admin). |
| `progress.preview` / `progress.set` | set | One registered student's learning activity for one published lesson of their program: `unopened` (no saved coverage or playback sessions), `partial` (first video opened, 40% watched), `completed` (every video fully watched). Writes video coverage and playback sessions. Use the timeline override to set dated lesson finishes. |
| `progress-timeline.preview` / `progress-timeline.apply` | apply | Replace playback and current-release finishes on four existing lessons for one registered synthetic student. Record expired unwatched access and a 48-hour self-serve extension. |
| `progress-retime.preview` / `progress-retime.set` | set | Shift one existing staff-granted access window and its playback dates together. |
| `artworks`, `sections` | no | The bundled artwork library (id, subject, title, own color) and the open year's curriculum sections with level, track and artwork. |
| `section-artwork.preview` / `section-artwork.set` | set | Set or clear artwork and color (null keeps the artwork's own) on up to 500 open-year sections of the synthetic academy. Replaces only those sections' artwork and advances each affected program's curriculum revision. |
| `staff`, `announcements`, `announcement`, `announcement-audience`, `announcement-scope` | no | Registered synthetic staff accounts (`account`, role, `userId`); announcements you can see (by box); one announcement as staff see it; audience search; an instructor's announcement scope. |
| `avatar.preview` / `avatar.set` | set | Preview or replace/remove the profile picture for one registered synthetic student or staff logical account. `imageBase64` accepts a JPEG, PNG or WebP source and is re-encoded with the normal avatar rules; `null` removes the picture. |
| `announcement.save`, `announcement.correct`, `announcement.withdraw`, `announcement-scope.set` | yes | Announcements domain as you: create (the `announcementId` is the create identity) as a draft, schedule or publish now; correct title/body (`expectedVersion`); withdraw; replace an instructor's grades/groups (management). |
| `announcement-as.preview` / `announcement-as.apply` | apply | One announcement command as a registered synthetic staff account (`account` from `staff`): `save` (draft, schedule or publish), `correct`, `withdraw`, or `scope` (replace a registered instructor's grades/groups). The same database functions as the app run as that account, so its role and instructor scope apply. Use it for management scenarios: your own role in the synthetic academy is Instructor. |
| `announcement-activity.preview` / `announcement-activity.set` | set | Set read state and replace the reaction (null removes it) of registered synthetic recipients of one published announcement: students and their parent reports by `studentRecordId`, staff by `account`. Only the named recipients change. |

Ordinary writes (`marks.save`, `assignment.*`, `concern.message`) use your current staff permissions in the synthetic academy (you are an Instructor there). Scoped synthetic writes (`fixture.apply`, `lesson.create`, `progress.set`, `section-artwork.set`, `announcement-as.apply`, `announcement-activity.set`, `avatar.set`) call one private database function each, which repeats the grant, run and target checks inside its own transaction, refuses a run that is being refreshed (`busy`), replays an identical retry with the same `key` and refuses the same key with different input (`idempotency_conflict`). Every scoped write is recorded in the append-only `edra_private.dev_cli_writes` (developer, grant, run, operation, target, receipt). External deliveries stay suppressed through the existing synthetic-run triggers. Nothing regenerates or refreshes the academy.

### Retries and keys

`call … --apply` adds a `key` when the operation takes one and you did not pass it, and prints it. If the response is lost, the CLI retries the identical request twice; after that, rerun with the printed key (`--input '{…,"key":"<uuid>"}'`). An identical retry returns the original result (`replayed: true`); never reuse a key for a different change. Scripts derive their keys from the invocation ID: rerun a script with `--invocation <uuid>` from its output to replay the writes that completed and continue.

### Errors

`unauthorized` (sign in again: expired, logged out, session ended or access removed), `academy_required` (the grant covers several academies and none was named) and `academy_unavailable` (the named academy is not, or no longer, covered; both list the granted `academies`), `apply_required`, `invalid_request` (with `issues`), `unsupported_command`, `unregistered_student`, `not_found` (also for another academy's records), `conflict` (stale version; the current row is included, read it again and review before retrying), `replaces_answers`, `busy`, `idempotency_conflict`, domain codes such as `not_recipient` or `year_unavailable`, and fixture codes below.

## Discover and select

```bash
npm run dev:data -- login
npm run dev:data -- status
npm run dev:data -- call students
npm run dev:data -- call lessons
npm run dev:data -- call assignments --input '{"state":"active"}'
npm run dev:data -- call exams
```

With several academies granted, choose where commands act:

```bash
npm run dev:data -- academies                       # granted academies and the default
npm run dev:data -- use math                        # change the default
npm run dev:data -- call students --academy code    # one command in another granted academy
```

To add an academy that is not in the grant, `login` again and select it (a new login replaces the local credential; `logout` first to revoke the old grant immediately).

## Worked example: one student's lesson progress

Pick a student and a published lesson of their level from `call students` and `call lessons`, then preview (no writes):

```bash
npm run dev:data -- script lesson-progress --param student=<studentRecordId> --param lesson=<lessonId> --param state=partial
```

When the owner asked for the change, apply it, then adjust it:

```bash
npm run dev:data -- script lesson-progress --param student=<id> --param lesson=<id> --param state=partial --apply
npm run dev:data -- script lesson-progress --param student=<id> --param lesson=<id> --param state=completed --apply
npm run dev:data -- script lesson-progress --param student=<id> --param lesson=<id> --param state=unopened --apply
```

The result reports `before` and `after` from the staff progress read (`opened`, `watchedSeconds`, `completed` per item), what happened to attached assignments (completed records the work as received through the assignments domain; the other states clear unmarked received work back to expected; marked work is kept and reported), and `otherUnchanged` for a second registered student (`--param compare=<id>` to choose one). Verify in Edra: reload the student's sheet → Learning, or the lesson's progress panel. Single calls work too:

```bash
npm run dev:data -- call progress --input '{"studentRecordId":"<id>","lessonId":"<id>"}'
npm run dev:data -- call progress.set --apply --input '{"studentRecordId":"<id>","lessonId":"<id>","state":"completed"}'
```

## Overriding an existing student's Online Timeline

```bash
npm run dev:data -- script progress-timeline --param student=<id> --param twoDays=<lessonId> --param fiveDays=<lessonId> --param expired=<lessonId> --param extension=<lessonId>
```

Use four distinct published lessons in the student's placement. The two completions need existing access windows that cover the requested playback dates. The expired lesson needs no grant or an expired one. The extension lesson needs an expired grant and the student needs an unused annual extension. Add `--apply` to override playback and current-release finishes in place. The script reads back the staff timeline and verifies the new events.

To move an existing lesson's timeline to a different date, preview with:

```bash
npm run dev:data -- script progress-retime --param student=<id> --param lesson=<lessonId> --param startsAt=2026-09-25T09:00:00+02:00
```

Add `--apply` to shift the staff grant, opens, progress saves and finish by the same amount. This preserves watch coverage and the access window's duration. It requires a single staff grant without a revocation or extension, and the replacement start must fall on or after publication and enrollment.

## Generating records: a lesson with a complete assignment

```bash
npm run dev:data -- script lesson-with-assignment --param level=preparatory-3                 # preview
npm run dev:data -- script lesson-with-assignment --param level=preparatory-3 --param response=upload
# For an authorized creation, append --apply. Use response=upload for prompted file submissions.
# Verify the returned assignment ID with the assignment read and inspect parts[0].responseMode and questions.
npm run dev:data -- script lesson-with-assignment --param level=preparatory-3 --param title="Loops recap" --apply
```

It reuses the dev-academy question bank (`scripts/dev-academy/bank/`) for a written part and choice questions, creates the assignment through the assignments domain, checks it is complete (`ready`), then creates a published lesson with placeholder videos and the assignment attached. Verify: reload the academy's Content page (the lesson is at the end of its level's program root) and the assignment page.

## Message records in a concern

`concern-records` finds the first record of each requested picker kind and sends them in one message to a concern you take part in (the Staff room unless `--param concern=<id>` from `call concerns`), then reads the concern's records back as you see them:

```bash
npm run dev:data -- script concern-records                                                    # preview: searches and plans the send
npm run dev:data -- script concern-records --param kinds=student,assessment,session --param body="Please review" --apply
npm run dev:data -- call concern.records --input '{"concernId":"<id>"}'
```

The result lists the chosen records, kinds with no match (`missingKinds`), the sent message and its records as read back, and the concern's own linked records (empty for the Staff room and private chats). Rerunning with the reported `--invocation` returns the same message instead of sending another. Verify in Edra: open the concern panel → the concern; the message shows one compact card per record, and each opens its sheet or page. Archived, removed or no-longer-readable records show as unavailable. The send is an ordinary staff message: other synthetic participants receive in-app notifications as usual.

## Assignment marks

```bash
npm run dev:data -- call marks --input '{"assignmentId":"<id>","studentRecordId":"<id>"}'
npm run dev:data -- call marks.save --apply --input '{"assignmentId":"<id>","studentRecordId":"<id>","expectedVersion":3,"marks":[{"partId":"<id>","score":"7.5"}]}'
```

Use the `version` from `marks` as `expectedVersion`. Marks and corrections stay private until announced in Edra; announced results and their history are preserved (a changed mark of an announced result becomes a pending correction). Verify on the assignment's marking page after a reload.

## Paper-exam fixtures

Two named historical states on a closed paper exam (every part Written Work, closure settled) for a registered student who is eligible for it and has no work, attempt or result:

- `paper-exam-unmarked`: accepted physical work, every mark unset.
- `paper-exam-partial`: accepted physical work with `marks` on a strict, non-empty subset of the Written Work questions (exact decimals within each maximum), the rest unmarked.

`receivedAt` must fall in the original window, at or after the student's enrollment and opening and before actual closure. The work is materialized as the dev-academy loader accepts historical paper work: you are the recorded confirmer, the receipt time is historical, existing exam locks are kept, marks stay private, nothing is announced and official results of other students are untouched.

```bash
npm run dev:data -- call exam --input '{"examId":"<id>"}'                    # question IDs
npm run dev:data -- call fixture.preview --input '{"scenario":"paper-exam-partial","examId":"<id>","studentRecordId":"<id>","receivedAt":"2026-11-20T09:00:00+02:00","marks":[{"questionId":"<id>","score":"3"}]}'
npm run dev:data -- call fixture.apply --apply --input '{…same input…}'
npm run dev:data -- call exam.student --input '{"examId":"<id>","studentRecordId":"<id>"}'
```

Refusals: `exam_not_closed`, `not_paper_exam`, `not_eligible`, `invalid_received_at`, `existing_work`, `invalid_marks`, `busy`. Verify on the exam's marking page after a reload.

## Section artwork

Sections start without artwork. To give the synthetic academy's sections varied artwork for UI work, run the `section-artwork` script (dry run first; `--apply` only when the owner asked for the change):

```sh
npm run dev:data -- script section-artwork                                   # preview: every section without artwork
npm run dev:data -- script section-artwork --param level=preparatory-3 --param subject=physics --apply
npm run dev:data -- script section-artwork --param only=all --param color=#2f6fe0 --apply   # replace all, one color
npm run dev:data -- script section-artwork --param clear=yes --apply         # remove artwork again
```

Each section gets a stable pick from the chosen subject (`all` by default), so reruns keep the same artwork and neighbouring sections differ. The script reads the sections back and fails if a target lacks its new artwork or another section changed. Verify in Edra under Content: the sections show their tiles in place of the folder. Academy banners are not a fixture: every academy already has one, and generated Owner or Head Admin identities change it on Profile.

## Announcements

The `announcements` script builds the announcement scenarios on the synthetic academy without rebuilding it (dry run first; `--apply` only when the owner asked for the change):

```sh
npm run dev:data -- script announcements                        # preview: what would be created
npm run dev:data -- script announcements --param scenario=scope --apply   # only instructor publishing scope
npm run dev:data -- script announcements --apply --invocation <uuid>      # every scenario; rerun with the same invocation to replay
```

Acting as the run's registered Owner (or Head Admin/Admin), it assigns the first registered instructor to the first group and clears the second instructor's scope (with and without publishing scope), then creates: a draft; a grade announcement scheduled for tomorrow; an academy-wide announcement to students and parents that is then corrected (edited) and receives several student and parent reactions with mixed read state; a group announcement linked to the most recent session when there is one; a parent-only grade announcement; a staff-only announcement with a staff reaction and one read and one unread staff recipient; overlapping selections (two groups plus two individual students) to students only; an instructor-authored group announcement published as that instructor; and a withdrawn announcement. Announcement ids and keys come from the invocation, so a retried run replays rather than duplicating. It checks each command's resulting state (and, where your own staff role can read an announcement, its recipients, reactions and edit marker) and fails unless every state, the edit and the withdrawal match. Nothing is sent outside Edra: announcements create no WhatsApp, SMS, email or push messages.

Verify in Edra: as the developer, Announcements shows Sent, Drafts and scheduled and Received; preview identities (Developer mode) show the instructor's own announcements only, a student's Notifications (`/notifications` on the student host) and a student's parent report preview with its Announcements section.

## Writing a data script

A script is an ES module. Put reusable ones in `scripts/dev-data/scripts/<name>.mjs` (listed by `scripts`, run by name); an ad hoc one can live anywhere under `web/` and run by path. No CLI or server change is needed to add one.

```js
export const description = "One line for the scripts list";
export const writes = true;                       // false for read-only scripts
export const params = {
  student: { description: "Student record ID", required: true },
  state: { description: "…", choices: ["a", "b"], default: "a" },
};
export default async function run(ctx, params) {
  // ctx.context: status data (academy, runId, levels, academicYear, staffRole, academies) of the run's one academy
  // ctx.call(operation, input): any catalogue operation; returns data or throws with the error code
  // ctx.key(label): stable idempotency key for this invocation and label
  // ctx.apply: false in a dry run; write calls then return their preview (or { planned: true })
  // ctx.tool("dev-academy", ["dry-run" | "inspect" | "verify", …]): existing read-only tooling
  // ctx.log(...): progress to stderr
  return { /* JSON result */ };
}
```

Rules: use `ctx.call` for every read and write (never a database client or keys); derive keys with `ctx.key`; read back through the same reads Edra uses and return what changed; check that other students are unaffected when the operation targets one student. Scripts may import pure generators from `scripts/dev-academy/` (names, question bank, scenario helpers) to produce content. `npm run test:dev-data` checks every repository script's exports.

**Persisted state an operation does not cover yet** needs a typed operation. Add a scoped database function in an ordinary migration using `edra_private.dev_cli_scope`, registered-student and academy checks, `dev_cli_replay`/`dev_cli_record`, one transaction, and effect suppression, or reuse a domain service. Name the exact synthetic fixture state that the operation can replace. Register it in `src/modules/development/cli/commands.ts` and cover it in `supabase/tests/dev_data_cli.sql`. The CLI and existing scripts pick it up from the catalogue.

## Existing tooling

Full synthetic academy creation, verification, refresh and reset stay under `npm run dev:academy` (see `scripts/dev-academy/README.md`) with their own Management API credentials and approvals; they are separate from this grant. A script may call only the read-only actions through `ctx.tool`: `dry-run` (pure, no credentials) and `inspect`/`verify` (read-only, using your own Management credentials via `--env FILE`; the app server enforces nothing for them). `create`, `refresh` and `reset` are refused from scripts. Editing data never refreshes the academy, and a refresh refuses nothing on account of earlier edits (it replaces the academy's fixture history; the edit audit is kept).

## Verification evidence

- V9 multi-domain fixture script (`v9-fixture`): applies validated V9 fixtures and optional reviewed contextual text payloads idempotently via typed operations; see [Edra V9 development fixtures](dev-v9-fixtures.md).
- Unit: `npx vitest run src/modules/development/cli` (grant flow, multi-academy consent, per-academy sealing and selection, local-only gating, token binding, catalogue, apply gating, replacement guard, conflicts, cross-academy and unregistered refusals, log contents) and `npm run test:dev-data` (CLI helpers, credential file mode, script resolution, tool allowlist, script exports, V9 fixture script).
- Database (disposable GitHub Actions instance): `npm run test:db -- announcements` covers the developer announcement functions' grants; `npm run test:db -- dev_data_cli` (grants and every refusal, multi-academy grants: all-or-nothing consent, family exchange, per-academy liveness and revocation, per-run scoped checks and per-academy keys, fixtures, lessons, progress, rollback, audit, suppression) and the `DX1`–`DX3` scenarios in `supabase/tests/concurrency.sh` (concurrent identical retries, competing keys, refresh refusal).
- Hosted smoke test: with the owner's authorization, through the local app against the development project; record results in the pull request.

## Related: inbound WhatsApp verification

Signup and parent-link verification state is created by the flows themselves, not by this CLI. To complete a verification you started in the local app without a phone, deliver a signed inbound message with `npm run dev:whatsapp-inbound` as described in [WhatsApp verification](whatsapp-verification.md#development); the same write-authorization rule applies.

### Academic notes

Choose an active registered annual student record from `npm run dev:data -- call students`. Preview a single note with
`npm run dev:data -- script academic-note --param student=<id> --param audience=both`.
Use `staff` (default), `student`, `parent` or `both`. Optionally pass `--param body="…"`. Only on an explicit request to write this fixture, append `--apply`. Reuse the invocation ID for an identical retry. The command appends one note through the developer's staff authority. Check the student record, the connected student's Notifications and the staff parent report preview against the selected audience. No WhatsApp message is sent.

### Multi-academy synthetic student

With a multi-academy CLI grant covering both ready academies of the same developer, link a registered primary synthetic student from one academy into the second and enrich their target activity:

```bash
npm run dev:data -- script shared-student --academy edra-dev-aa0f29a1 --param source=code               # preview
npm run dev:data -- script shared-student --academy edra-dev-aa0f29a1 --param source=code --apply       # link and enrich
```

Re-running the script when the target `logicalId` is already linked enriches that student in place without creating duplicate profiles or Auth accounts. External deliveries stay suppressed and each academy's `studentRecordId` stays scoped to its own run. Verify in Edra by opening the student through `npm run dev:agent -- open --academy code --persona shared` (or Developer mode **View as student**) and switching between both academies in the student portal.
