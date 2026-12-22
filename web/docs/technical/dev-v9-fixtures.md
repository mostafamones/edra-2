# Edra V9 development fixtures, bounded AI text backfill, and local student credentials

`edra-dev-v9` is an additive development-academy recipe and fixture system covering all eight Edra product domains while keeping the existing deterministic generator (`scripts/dev-academy/scenario.mjs`) authoritative and all `edra-dev-v1`..`edra-dev-v8` recipes byte-for-byte unchanged.

## Safety boundaries

- **Deterministic structure is authoritative.** Attendance, payments/coupons, exams, question bank items, staff roles, memberships, IDs, dates, statuses, targets, and relational structure are 100% scripted and deterministic.
- **AI generation is strictly bounded to contextual text backfill.** Model output is used only after deterministic records exist, and only for three text slot kinds:
  - `concern_message`: concern threads and chronological conversation replies.
  - `announcement_body`: announcement titles, bodies, and optional correction text.
  - `academic_note`: contextual staff check-in notes.
- **No direct model-to-database writes.** Model output is written only to a reviewable JSON file (`scripts/dev-academy/out/`), strictly validated against `edra-dev-v9-text-payload` v1, and checked for redaction/safety before anything is saved or applied.
- **Logical keys only in fixtures; deterministic IDs derived separately.** Fixture JSON (`edra-dev-v9-fixture` v1) forbids raw UUIDs everywhere. Deterministic UUIDs are derived from `(recipeVersion, seed, logicalKey)` (and `runId` when loaded) during compilation.
- **Redaction and safety checks.** Both outbound prompts and inbound model text reject raw UUIDs, phone numbers, email addresses, API keys/tokens/JWTs/passwords, HTML `<script>` payloads, SQL injection strings, control characters, and any structural fields (`id`, `status`, `role`, `date`, `amount`, `attendance`, `sql`, etc.).
- **Isolation and delivery suppression.** Cross-academy record links, cross-academy student targeting without shared enrollment, multi-academy staff sharing, out-of-scope instructor announcements, and owner-level developer roles are rejected. External deliveries (WhatsApp, SMS, email, push) remain strictly suppressed.

## Reference horizon (execution clock default vs explicit override)

- **Default (`source: "execution_clock"`):** V9 `dry-run`, `refresh --recipe edra-dev-v9`, `dev:v9` commands, and `dev:data -- script v9-fixture` default their reference horizon to the actual execution date in `Africa/Cairo`. Running on `2027-01-01` generates deterministic history through `2026-12-31` and shifts open exams, upcoming exams, scheduled announcements, active grants, booking links, and pending staff invitations relative to `2027-01-01`.
- **Reproducible override (`source: "explicit"`):** Pass `--reference-date YYYY-MM-DD` for reproducible tests, CI checks, and reviewed fixtures.
- **Idempotency:** The effective horizon is recorded in `scenario.config.horizon`, compiled fixture metadata, text payload metadata, and `dev:data` script output. Reruns on the same horizon day produce the same `scenarioHash`, `planHash`, and `invocationId`, so retries replay cleanly instead of duplicating records.
- **Chronological AI context:** Every text slot sent for contextual generation receives `effectiveDate`, `historyThroughDate`, `academicYear`, the slot's occurred/scheduled date, sender/author role, audience/record labels, and `priorMessages` chronology (with zero PII, phones, UUIDs, or secrets).

## Eight domains covered

Checked-in sample fixture: [`scripts/dev-academy/v9/fixtures/default-v9.fixture.json`](../../scripts/dev-academy/v9/fixtures/default-v9.fixture.json) and sample text payload: [`scripts/dev-academy/v9/fixtures/default-v9-text.json`](../../scripts/dev-academy/v9/fixtures/default-v9-text.json).

1. **Shared multi-academy student (`sharedMultiAcademyStudent`)**: One synthetic student (`student:01` / persona `shared:karim`) linked across `academy:primary` and `academy:secondary` with one Auth identity, distinct academy profile and annual record IDs per academy, independent placements and secondary progress/notes, single-academy staff enforcement, and delivery suppression.
2. **Student and parent access (`studentAndParentAccess`)**: Active, expired, and revoked access grants, 48-hour self-serve extension, active/revoked/secondary parent report links, parent messaging consent with delivery suppression, booking links, and student preferences.
3. **Announcements and notifications (`announcementsAndNotifications`)**: Instructor publishing scopes (scoped vs unscoped), draft, scheduled, published, corrected, session-linked, parent-only, staff-only, instructor-scoped, and withdrawn announcements, student/parent/staff read & emoji reaction activity, and in-app notifications with zero outbound delivery.
4. **Concerns and messaging (`concernsAndMessaging`)**: Staff room, formal concern with linked records (`student`, `content_lesson`, reopened state), direct concern (settled state), chronological messages with attached records, mute state, and reactions.
5. **Question bank and online exams (`questionBankAndOnlineExams`)**: Question-domain labels, topic/source document/source section collections, multiple-choice and written-work questions linked to lessons and exams, plus automatic historical, mixed historical (unmarked, partial, private, departure count), open, and upcoming online exams.
6. **Payments and entitlements (`paymentsAndEntitlements`)**: Coupon types, coupon batches, valid 8-character coupon codes (`available`, `redeemed`, `revoked`), redemptions issuing lesson access grants, and multi-step entitlement chains (`staff` -> `staff_extension`).
7. **Lifecycle edge cases (`lifecycleEdgeCases`)**: Late-joiner zero pre-enrollment absence/missing-work guard, student suspension and restore audit revisions, archived student preserving official history, replacement attendance invariants, result corrections, student/parent/internal/deleted academic notes, all five lesson lifecycle states, and assignment work overrides.
8. **Staff roles and workflows (`staffRolesAndWorkflows`)**: Owner, Head Admin, Admin, three Instructors, suspended staff member (blocked from acting after suspension), pending/accepted/revoked staff invitations, strict single-academy staff isolation, and verified role-permission workflow checks.

## Environment variables and offline mode

| Variable | Default | Purpose |
| --- | --- | --- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | *(none)* | Optional. Required only for explicit model-assisted `generate-text` runs without `--offline`. Sent via `x-goog-api-key` header only; never printed, logged, or placed in URLs. |
| `GOOGLE_GENERATIVE_AI_MODEL` | `gemma-4-31b-it` | Optional model identifier for bounded contextual text generation. |

- **Offline deterministic mode:** `dry-run --recipe edra-dev-v9`, `validate`, `preview`, `generate-text --offline`, and `apply --offline-plan` require **no** `GOOGLE_GENERATIVE_AI_API_KEY` and make zero network calls, using checked-in fixtures and deterministic fallback templates.
- Explicit `generate-text` without `--offline` and without `GOOGLE_GENERATIVE_AI_API_KEY` fails with exit code `1` and an actionable message.

## Commands (run from `web/`)

All V9 subcommands are available through `npm run dev:v9 -- <subcommand>` or `npm run dev:academy -- fixture <subcommand>`.

```bash
# Pure deterministic V9 scenario dry-run (defaults to today's Cairo horizon; override with --reference-date)
npm run dev:academy -- dry-run --recipe edra-dev-v9
npm run dev:academy -- dry-run --recipe edra-dev-v9 --reference-date 2027-01-01

# Validate fixture + optional reviewed text payload (100% offline)
npm run dev:v9 -- validate
npm run dev:v9 -- validate --reference-date 2027-01-01 --text scripts/dev-academy/v9/fixtures/default-v9-text.json

# Preview compiled 8-domain counts, derived plan hash, invocation ID, and apply plan (100% offline)
npm run dev:v9 -- preview --reference-date 2027-01-01

# Generate bounded contextual text payload ONLY (after deterministic records are compiled; never writes to DB)
npm run dev:v9 -- generate-text --offline --out scripts/dev-academy/out/v9-text.json
npm run dev:v9 -- generate-text --out scripts/dev-academy/out/v9-text.json   # uses GOOGLE_GENERATIVE_AI_API_KEY + gemma-4-31b-it

# Preview apply plan offline (no running local app needed)
npm run dev:v9 -- apply --offline-plan --reference-date 2027-01-01

# Preview / apply via the reusable typed dev:data script (requires `npm run dev:data -- login`)
npm run dev:v9 -- apply --text scripts/dev-academy/out/v9-text.json --academy <primary-slug> --secondary <secondary-slug>
npm run dev:v9 -- apply --text scripts/dev-academy/out/v9-text.json --academy <primary-slug> --secondary <secondary-slug> --apply

# Or invoke the reusable developer-data script directly:
npm run dev:data -- script v9-fixture --param secondary=<secondary-slug>
npm run dev:data -- script v9-fixture --param secondary=<secondary-slug> --apply
```

## Local-only synthetic student credential reissue and handoff

Existing generated synthetic passwords are sealed with AES-256-GCM in `edra_private.dev_accounts` and are never printed to chat, CI logs, normal stdout, or committed fixtures.

To test the student app (`http://learn.edra.localhost:3000/<slug>`) with complete synthetic student credentials — including the shared Karim identity across two academies — use the **local-only** `credentials` command:

- **Refused in CI and production** (`CI`, `GITHUB_ACTIONS`, `NODE_ENV=production`).
- **Registered synthetic students only** (`kind = 'student'`, `state = 'loaded'`, ready unlocked run in allow-listed development project). Refuses real accounts and staff accounts.
- **Two workflows:**
  1. **Password-free direct browser handoff (`handoff`)**: prints redacted metadata and the exact `npm run dev:agent -- open <slug> <logicalId>` short-lived session handoff command (zero password written).
  2. **Scoped password reissue (`reissue`)**: defaults to read-only dry-run. With `--apply`, rotates each selected student's Supabase Auth password to a fresh CSPRNG secret, re-seals `edra_private.dev_accounts.credential_ciphertext` bound to the **owning run's AAD** (`coalesce(source_run_id, run_id)` so shared identities like Karim stay usable in Developer Mode and `dev:agent` across both academies), and writes a short-lived (`--ttl-minutes`, default 60, max 240) JSON file with mode `0600` **outside the repository checkout** (`~/.config/edra/student-credentials/`). Normal stdout prints only redacted summaries (masked phone, `passwordRedacted: true`).
- **Rotation and revocation (`revoke`)**: rotates the selected synthetic student account(s) to fresh unexported CSPRNG passwords (re-sealed in the registry) and deletes the local `0600` credential file.

```bash
# 1. Password-free direct handoff (recommended when testing in an agent browser)
npm run dev:v9 -- credentials handoff --project fgbcjlibwgxylfwmocgx --slug <slug> --persona shared:karim

# 2. Read-only preview of scoped password reissue (writes nothing)
npm run dev:v9 -- credentials reissue --project fgbcjlibwgxylfwmocgx --slug <slug> --persona shared:karim
npm run dev:v9 -- credentials reissue --project fgbcjlibwgxylfwmocgx --slug <slug> --persona all --limit 10

# 3. Execute local-only password reissue to ~/.config/edra/student-credentials/<slug>-<ts>.json (mode 0600)
npm run dev:v9 -- credentials reissue --project fgbcjlibwgxylfwmocgx --slug <slug> --persona shared:karim --ttl-minutes 60 --apply

# 4. Inspect or clean expired local credential files (redacted metadata only)
npm run dev:v9 -- credentials list --purge-expired

# 5. Rotate passwords again and delete the local credential file after testing
npm run dev:v9 -- credentials revoke --project fgbcjlibwgxylfwmocgx --slug <slug> --persona shared:karim --file ~/.config/edra/student-credentials/<file>.json --apply
```

## Legacy academy slug rename assessment (`edra-dev-aa0f29a1` -> `code4beginners`)

Use the read-only assessment command to inspect format, reserved-slug, and database blockers:

```bash
npm run dev:v9 -- rename-slug --from edra-dev-aa0f29a1 --to code4beginners --dry-run
npm run dev:v9 -- rename-slug --from edra-dev-aa0f29a1 --to code4beginners --project fgbcjlibwgxylfwmocgx --dry-run
```

**Current status and gap:**
- `code4beginners` satisfies `academies_slug_format` (14 lowercase alphanumeric characters) and is not in the reserved platform route list (`app`, `learn`, `auth`, `onboarding`, `api`, `invite`, `account`, `profile`, `calendar`, `content`, `assignments`, `quizzes`, `attendance`, `results`).
- However, `public.academies` enforces the `BEFORE UPDATE OF slug` trigger `academies_slug_immutable` (`public.prevent_academy_slug_change()` in `20261130235959_migration_baseline.sql`), which unconditionally raises `'Academy links cannot be changed after creation'`.
- **No supported CLI or RPC rename operation currently exists.** Do not direct-write around the trigger. Supporting an atomic rename requires an owner-approved migration adding a strictly scoped `edra_private.dev_rename_academy_slug(p_run_id, p_expected_slug, p_new_slug)` function that:
  1. Verifies the target is a `ready`, unlocked registered synthetic run (never a real academy) with zero active `dev_controls` and zero active `dev_agent_sessions`.
  2. Verifies the new slug passes `academies_slug_format` and uniqueness (`academies_slug_unique_idx`).
  3. Allows the controlled transaction-local slug update inside `prevent_academy_slug_change()` only for that locked synthetic run, updating `public.academies.slug` atomically while preserving `academy_id`, `run_id`, `scenario_hash` (which excludes slug), and all `annual_student_record_id` URLs.
  4. Requires refreshing local CLI defaults (`npm run dev:data -- use code4beginners`) afterward.
