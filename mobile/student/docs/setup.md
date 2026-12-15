# Student setup

After every sign-in and every session restore, the production root reads the student's global setup status and routes by it: verify a parent contact, choose the school level, then continue to joining or Home. Setup is bound to the scoped bearer API of the student onboarding contract (`web/docs/api/student-onboarding.md#student-setup` and `student-onboarding.openapi.yaml`, web commit `9b73e9a7`). Product rules: the owner-approved student specification (`mobile/docs/student/screens.md`, Authentication and joining, step 3, with the parent and level examples), not yet on this branch.

## Routing

`RootScreen` renders `SetupHost` for an authenticated account (`rootContent` `signedIn`). `SetupHost` owns one `StudentSetupFlow` (`src/features/setup/setupFlow.ts`) per `AccountScope`, keyed by the scope object, so a sign-out, another account or a second sign-in of the same user gets a fresh flow and nothing carries over. The flow is disposed when the scope changes or the root leaves the signed-in state.

`GET /api/v1/student/setup` decides the step; the app never infers one:

| `next_step` | Shown |
| --- | --- |
| `parent` | Parent contact (step 1 of 2) |
| `level` | Choose your level (step 2 of 2) |
| `join`, `done` | The completion seam: `SetupHost` calls `complete(next)` |

Verified steps are reused: a verified parent is never asked again and a set level is fixed. Returning to the app (or to the screen) quietly re-reads setup, so a step finished on another device or in the web portal is not asked again; a quiet read that fails, or that reports the same step, keeps the current view and input. `409 SETUP_COMPLETE` and `409 PROFILE_INCOMPLETE` re-read setup and follow the service. A failed first read shows **Try again**; a staff account (`403 STUDENT_ACCOUNT_REQUIRED`) is blocked with only **Sign out**. `401` is handled by the transport and session (one refresh, then sign-out of that scope only).

### Joining

`postSetupDestination(next, hasPendingInvitation)` (`src/features/setup/destination.ts`) returns `invitation` (a pending invitation goes to joining even when an academy is already connected), `joinOptions` (Scan QR code, Paste invite link, Skip for now) or `home`. `complete` renders `JoiningRoot`, which follows it ([joining](joining.md)); `home` is the [academy landing](joining.md#academy-landing). When joining reports `setup_required`, **Continue setup** remounts `SetupHost` to re-read the status. Setup never reads, clears or replaces the pending invitation; it stays in `LinkIntake` and secure storage through setup and sign-out.

## Parent contact

The number field takes an Egyptian mobile number with the `+20` prefix hint. It must differ from the login number: the flow compares it with the access token's `phone` claim before sending (`SetupService.accountPhone`), and `422 SAME_PHONE` from the service is shown on the field too. `400 INVALID_REQUEST` and `422 UNSUPPORTED_RECIPIENT` are field errors.

The service lists `parent_methods`:

- **WhatsApp link** (first when offered): **Share WhatsApp link** opens a link with `POST …/parent-verifications` and the system share sheet (which includes Copy) so the parent sends the prefilled message from exactly that number. The student must not send it themselves. While the step is focused and the app is active, `GET …/parent-verifications/current` is checked every 3 s; returning to the app checks at once; backgrounded or covered, checks stop. Two failed checks show a warning while waiting continues. `verified` re-reads setup. `expired`, `locked`, `superseded`, `none` or a different link id end the link (the service replaced it); a link past its expiry plus the five-minute delivery grace ends locally even offline. **Create a new link** waits for `retry_at`. `409 PARENT_LINK_UNAVAILABLE` switches to a code for the same number in the same tap.
- **Code** (fallback, or **Send a code instead**): `POST …/parent-codes`, then the six-digit code (`POST …/parent-codes/{id}/verification`). `INVALID_CODE` with reason `incorrect` clears the code for another try; `expired`, `locked` or `used` require **Send a new code**. Resending waits for `retry_at`. `502 DELIVERY_FAILED` and throttling are form errors.

`429 THROTTLED` blocks new challenges until `Retry-After` (30–60 s cooldown or the hourly limit).

### Interruptions

Setup restores an interrupted parent challenge from the service, not from local storage:

- A `pending` `parent_link` in setup status resumes the waiting step. The link URL is never returned again, so the screen offers **Create a new link** (after `retry_at`) while it keeps checking the old one, which the parent may still answer.
- Otherwise `GET …/parent-codes/current` resumes an open code challenge with its resend time, or carries its `retry_at` as the earliest new code.
- An ended link prefills its number.

**Change number** withdraws the open link (`DELETE …/parent-verifications/{id}`) or code (`DELETE …/parent-codes/{id}`) and returns to the number with it filled in; back (the Android back button) cancels and clears it. The withdrawal must be acknowledged: until then the old challenge could still verify, so a failure keeps the step with **Couldn't cancel this verification. Try again.** An ended link has nothing to withdraw.

## Level

The levels come from setup status and are grouped by stage: a segmented **Preparatory** / **Secondary** control (tabs with a selected state), then a radio group of **First**, **Second** and **Third** for that stage. Switching stage clears a level from the other stage. **Finish setup** sends `PUT …/level` `{ level_id }`; with no choice it shows **Choose your level.** A lost answer keeps the choice and **Try again** repeats the same level (idempotent). `PROFILE_INCOMPLETE` re-reads setup, which decides (the parent is not verified, or a level is already set).

## Screens and accessibility

`SetupScreen` uses the authentication frame (`AuthScaffold`) with the Edra wordmark, **Sign out** over the hero and the primary actions pinned to the bottom of the column, matching the approved parent and level examples. The step label (“Student setup · 1 of 2”) is read as “Student setup, step 1 of 2”; titles are headers. Light and true-black dark come from the semantic tokens; state colors always come with text. The column scrolls above the keyboard; the number submits with the keyboard's Go key and the code verifies when its sixth digit is entered (one-time-code autofill). iOS announces errors, notices and the offline state; Android uses live regions. Status lines are read as one element. Tap targets are at least 44 pt.

Sign-out ends the account scope first: in-flight setup requests are cancelled, late answers are ignored, timers stop and the flow drops the number, link and code. Nothing in setup is persisted, logged or placed in routes.

## Integration

`AppServices.setup` (`src/services.tsx`) is `ApiSetupService` (`src/api/studentSetup.ts`) in every configured build, over the shared bearer `ApiClient` (per-request token, `credentials: "omit"`, one refresh after a 401, scope cancellation). Unconfigured builds have no session and no setup.

| Operation | Binding |
| --- | --- |
| `readSetup` | `GET /api/v1/student/setup`, every field validated (steps, six level ids, methods, link state) |
| `openParentLink` | `POST …/setup/parent-verifications` `{ phone }`; only a `https://wa.me/` link is accepted. Not repeated automatically (a new link supersedes) |
| `readParentLink` | `GET …/parent-verifications/current` |
| `withdrawParentLink` | `DELETE …/parent-verifications/{id}` → `withdrawn` |
| `sendParentCode`, `readParentCode` | `POST …/parent-codes` `{ phone }`, `GET …/parent-codes/current` |
| `verifyParentCode`, `cancelParentCode` | `POST …/parent-codes/{id}/verification` `{ code }`, `DELETE …/parent-codes/{id}` |
| `chooseLevel` | `PUT …/setup/level` `{ level_id }` |
| `accountPhone` | The current access token's `phone` claim, normalized (a pre-check only) |

Errors map by status and stable `code`, never by message (`SetupFailure`). Ids are UUID-checked before they reach a path. The contract takes no `Idempotency-Key`; the transport's key on writes is ignored by the server.

## Verification

`src/api/studentSetup.test.ts` is a contract test against a scripted API with the documented status codes, envelopes and `Retry-After`: bearer without cookies, request methods, paths and bodies, every decoded field, foreign links, substituted ids, every refusal code, 401 refresh and scope sign-out, cancelled scopes and the token phone claim. `src/features/setup/setupFlow.test.ts` drives the controller with a manual clock: routing by step, failed and staff loads, phone validation and the distinct-number rule, sharing and foreground-only polling, offline checks, every link ending, local expiry, new links after `retry_at`, the code fallback, interrupted link and code restoration, change and cancel with acknowledged withdrawal, throttling, level grouping and repeat, quiet refreshes, scope end and disposal, and the post-setup destination.

In development, **Setup preview** lists starting states (new student, code only, interrupted link or code, level, a lost level answer, a failed status read, a staff account, already complete) and runs the production screens over `PreviewSetupService` (`src/dev/previewSetup.ts`) with a preview account scope; it never contacts a service or touches the session or pending invitation. Parent numbers by last four digits: `1111` wait, `2222` too many, `3333` no connection, `4444` locked link, `5555` expired link, `6666` code not delivered, `7777` can't receive WhatsApp, `9999` two failed checks; `+20 100 999 0000` is the preview login number. Any other number verifies once its link is shared (the preview never opens the share sheet). Codes: `246810` accepted, `000000` ended, anything else incorrect.

`export:verify` fails if a production bundle contains any setup preview scenario, number or label, and requires the setup copy and `api/v1/student/setup` in both platform bundles. The setup routes are source-only on the web side (no environment verified); parent codes and the level step need the deployed `student-onboarding` function, and parent links need the inbound verification migration and webhook. The share sheet hand-off, keyboard placement, VoiceOver/TalkBack, large text and both appearances need device verification.
