# Development academy and Developer mode

Final owner decisions recorded 2026-10-21. This document defines the development tooling scope; implementation requires a separate implementation thread.

## Dataset

Create one synthetic academy in the existing cloud development Supabase project. Start with 20 fictional students and history **within the current academic year only**, beginning no earlier than August 16. This supersedes the original three-month request where it crosses the academic-year boundary. On 2026-11-27 the owner approved a 300-student expansion with richer statistics data and students joining late. The versioned `edra-dev-v4` recipe has 12 groups of 20, 25 or 30 students, weekly physical assignments and fortnightly historical paper exams. Enrollment is staggered throughout the current academic year, including recent joiners with little or no history. Earlier attendance and assessment cohorts exclude students who had not enrolled yet; pre-enrollment sessions and work must never become absences, missing work or zero scores. Existing registered recipes remain reproducible and are not overwritten.

Generate believable Egyptian names and valid-format synthetic contacts, with uniqueness where required. Use seeded randomness so a recipe, seed and reference date reproduce the same scenario. Secrets are independently random. Synthetic contacts must never receive actual OTPs or messages, including messages redirected to the developer by WhatsApp development routing.

Students have compatible levels, tracks and groups, linked test accounts, and correlated patterns of attendance and academic performance. Include attendance, recorded physical assignment work, exam work and published scores. Include missing work and work awaiting marking or announcement. Do not invent replacement resolution or include quizzes in the first dataset.

Generate actual records consumed by existing application services. Do not implement missing portal features, redesign screens, fabricate unsupported result visibility, or claim that seeded data proves a working UI. Recorded physical assignment work does not provide student online assignment submission.

## Answer-level expansion

On 2026-11-27 the owner approved richer question-level fixtures on top of the 300-student expansion. Version `edra-dev-v5` adds authored choice questions and per-question marking to physical assignments, with derived part marks. Assignment written work retains its existing score-only storage; typed student text is generated for online exam Written Work only.

Historical exams include completed online attempts with saved and accepted answers. Cover correct, incorrect and unanswered choice questions, varied distractors, typed responses of varied quality, partial credit and recorded zeroes. Preserve the distinction between unmarked work and zero scores. Mixed exams include submitted/unmarked, partially marked, complete/private and announced work; automatic online exams publish on acceptance as normal. Marks and totals must agree with answers and existing scoring rules. Question difficulty and per-student strengths vary within the synthetic model; this does not define new reporting metrics or add a topic taxonomy.

Use the existing acceptance, publication and solution-qualification contracts. Preserve enrollment eligibility, original attempt timers, immutable accepted answers/results and synthetic delivery suppression. These fixtures do not authorize changing the existing academy in place, creating live attempts in expired windows, or adding unsupported answer storage or analytics UI.

## Normal access

Add the owner's existing account to the synthetic academy as an Instructor. The academy appears in normal staff academy switching. Generated staff include an Owner, Head Admin, Admin and multiple Instructors. Generated student identities belong to the synthetic academy.

Developer authorization is separate from academy membership and roles. Initially only the owner's explicitly authorized account has it. Being an academy Owner never automatically grants Developer mode.

## Developer mode

Expose **Developer mode** in the authorized account's sidebar account dropdown in the development app.

Entering Developer mode shows a persistent frame around the normal application, with a top bar showing **Viewing academy as**, a staff identity/role selector, and **Exit preview**. Role choices use dedicated test accounts with actual server/database permissions, including distinct instructor identities.

Staff identity labels use each account's current display name, falling back to its full name. Saving an account name refreshes preview labels; opening the selector also refreshes its available names. Generated scenario names remain registry metadata.

Entering staff preview or switching staff identities preserves the current account settings page or synthetic-academy page, including its query parameters. The page reloads with the selected identity's data and normal permissions. Other destinations fall back to the synthetic academy home.

In the synthetic academy's student directory, **View as student** opens the selected linked student's real portal within the same preview frame. It is a developer action, not an instructor permission in ordinary academies. The frame identifies the student. Its identity selector also offers two student shortcuts, including an online-only student; it does not list the entire directory. The current student stays selectable, and Return to staff remains available. On 2026-10-25 the owner approved adding Nour Online as one extra linked synthetic student to the existing development academy, preserving the original 20 in-person students. Reserve synthetic login and parent contacts before Auth provisioning and encrypt the preview password through the existing registry.

**Return to staff** restores the previous staff test identity and directory context. **Exit preview** restores the owner's original identity and academy context. The controls remain accessible while viewing test identities.

Actions in preview persist to the synthetic academy. Normal authorization, tenant boundaries, snapshots and history rules apply. Internal attendance-based learning access is enabled; generated notifications and other external deliveries remain suppressed (confirmed 2026-10-26). Switching clears account-specific cached state. Reuse existing shared staff/student auth cookies: the owner accepts that switching affects other open development tabs. Independent sessions per tab are outside scope.

Preview retains its two-hour authority limit. When it expires, the client stops protected interactions and offers sign-in with a safe return destination. Session checks also run on focus, navigation and while the page is visible. Connectivity failures do not themselves sign the user out; recovery never extends preview authority or retries a failed mutation.

First implementation target: local web development execution against the configured cloud development project. Hosted preview activation is separate work; no production activation is included.

## Assessment JSON fixtures

Authorized developers can load a full Assignment or Exam fixture into a new draft in the synthetic development academy. Use one versioned JSON format with the type, title, instructions, audience, applicable due date or timer, ordered parts, questions, marks, answer data and images. Resolve references against the selected development academy and year. Show validation errors before saving, with locations in the fixture. Saving uses normal assessment rules and the question bank's exact-match and creation behavior. Retrying the same save does not duplicate the assessment or its questions.

The fixture describes what staff author. Loading it does not record student work, marks or results, create lesson attachments, open an exam window or publish learning content. Assignment cohort creation follows the normal first valid audience save.

## Local agent verification

The owner wants trusted agents running on their PC to verify assigned work in the running Edra application. They may use the owner's registered, ready synthetic development academies, including existing academies, and exercise the full staff and student workflows relevant to the task. This includes switching between generated identities, making ordinary product changes, checking persisted outcomes, navigating freely and capturing screenshots for UX and consistency review. Each identity exercises its normal permissions. A task assignment authorizes the synthetic interactions needed to verify that task.

This is the agreed verification scope. The developer authorizes a local agent runner once in their own browser. The runner opens independent generated-identity sessions in a dedicated agent browser, never the owner's, and finds the running local server and its checkout. Usage guide: [Local agent CLI](../../technical/dev-agent-cli.md). The existing Developer mode restores the owner's session on exit, and the developer CLI grant described below authorizes CLI operations.

## Agent data editing

Agents can make targeted changes to persisted synthetic data through a terminal command that calls the running local Edra development app. The developer signs in to Edra in the browser with their own authorized account and grants short-lived access to one or more of their own registered, ready synthetic academies in the configured cloud development project. Each command acts in one selected academy of that grant, and the server checks the developer's authority for that academy on every command; an academy that stops being ready, or belongs to another developer or project, is never reachable. Developer authorization is separate from staff roles, and student-targeted commands require a registered synthetic student from the selected run.

The first version includes ordinary assignment marking and explicitly named fixture overrides for states that ordinary staff actions cannot create on demand. Ordinary commands use existing domain permissions, validation, version checks and history. A fixture override identifies the scenario and target explicitly, writes a coherent synthetic state within one transaction and preserves existing accepted work and official results. Both command types preserve external delivery suppression. Editing a record does not regenerate or refresh the synthetic academy.

On 2026-12-10 the owner approved extending this into a scripted workflow. When an agent needs synthetic state for a new UI or domain, it authors or runs a parameterized developer data script from the checkout and runs it through the CLI against the selected registered academy, without changing the CLI dispatcher, defining a new academy recipe or refreshing the dataset. Scripts compose the CLI's typed operations; useful ones are kept as reusable repository scripts. Scripts may reuse the development academy's generators and invoke its read-only tooling; full create, refresh and reset workflows keep their existing commands and authorization. Scripts stay scoped to synthetic data in the selected academy, including records they create there; real students and staff, other academies and production are out of scope. The server verifies the developer's current authority and every target. Privileged keys stay server-side, and no endpoint accepts SQL or shell. State an operation does not yet cover gets a new typed, scoped operation in an ordinary migration. Operations keep delivery suppression, preserve official history and roll back incomplete writes. Scripts support generating synthetic records and enriching existing ones in place. When a feature introduces persisted state needed for development testing, add or extend a reusable scenario script and document how to run and verify it through the CLI.

The first demonstrations generate a published lesson with a complete attached assignment and create or adjust one student's progress against an existing lesson. The [lesson progress example](../../technical/dev-data-cli.md#worked-example-one-students-lesson-progress) demonstrates unopened, partial and completed states using the playback sessions and watched coverage that Edra reads. Verify that another synthetic student in the same academy retains their existing progress.

Usage guide: [Developer data CLI](../../technical/dev-data-cli.md), covering prerequisites, browser sign-in and sign-out, how to select and verify the academy and find record IDs, every supported command with copy-paste examples, which commands write, what each fixture changes, how to author and run scripts, and how to verify the result in Edra. It covers expired access, stale versions, unsupported operations and safe retries. Keep the guide and CLI help current as commands change. The owner must explicitly request a data change before an agent runs a write command.

When the owner asks to remake a scenario, use a named override to replace the specified fixture state on the existing registered synthetic records. The same record IDs stay available for testing. The override is limited to the selected synthetic data and audited through the CLI.

## Failure simulator

On 2026-10-28 the owner approved planning failure simulation for all currently implemented web pages, with an explicit coverage checklist. Login and onboarding failure scenarios are deferred for now. This is planning authorization; application implementation belongs in a separate implementation thread.

Provide a discoverable list of supported failure scenarios and controlled activation so the developer can inspect actual error UI and improve it. Coverage must account for each implemented page and its relevant operations, including shared error handling. Listing a page or registering a scenario does not establish verified coverage. Track missing handlers and unverified scenarios explicitly; do not silently omit them. Placeholder workflows do not become implementation requirements through this tooling.

The working proposal and route inventory are maintained in a local, Git-ignored planning checklist. Proposed details are not final product requirements until agreed.

## Lifecycle

Generation is a developer command with a read-only dry-run and verification. It does not automatically delete prior data or rebuild after a failure.

Provide a **separate destructive reset procedure** for a registered synthetic run. Preserve the real owner's account and all other academies. Review exact run impact before destructive execution; this planning decision does not authorize a reset during planning. Retrying generation must not duplicate accounts or silently destroy data.

## In-place refresh

On 2026-12-08 the owner authorized a versioned curriculum recipe (`edra-dev-v8`) and an in-place refresh of an existing registered synthetic academy, including the one with slug `code`. A refresh keeps the academy ID, slug, run registration, preview availability, every generated login and each student's annual record ID (student URLs), and may reuse the existing students; it replaces only that academy's fixture history, in one transaction that leaves the previous dataset intact on failure. It is refused for real people or data in the academy (including any question-bank content and uploaded media), an active preview, other projects and unregistered academies; the developer keeps their membership role. External effects stay suppressed. The recipe covers the current lesson curriculum, lessons recorded as taught, mostly level-wide assignments attached to taught lessons, replacement attendance, attendance-based access and staff progress evidence (opens, finishes, expiries and revocations). Question-bank population and linking are deferred. Details: `scripts/dev-academy/README.md`.

## First-run exclusions

No quizzes, replacement matching, prior/closed-year fixtures, lessons, video provisioning, files/media, parent reporting, parent-message delivery, coupons, correction histories or native app implementation. Existing placeholder pages remain placeholders.

## References

- Implementation briefs: [development tools plan](../../../planning/development-tools/README.md).
- [Academic-year rules](academic-structure.md#academic-years).
- [Staff/student permissions](../permissions.md).

Developer mode's **Preview academy** selector lists every registered ready synthetic academy belonging to the original developer, including older runs. Selecting one enters its generated Owner and loads only that run's identities. Existing academies remain intact. Academy changes share the control's revision/lease and original two-hour expiry; they never renew authority. Exit preview restores the original developer session and entry destination across all switches. Cross-developer, unregistered, non-ready, expired and stale selections are rejected. Successful transitions clear browser query data, failure overrides and exam identity state before navigation.
