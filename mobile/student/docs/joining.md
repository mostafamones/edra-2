# Joining an academy

After [student setup](setup.md), a student joins an academy from an invitation: a validated link opened from the OS, a scanned QR code or a pasted link. The academy is previewed before sign-in, the trusted service decides the path, and only an explicit confirmation connects. Bound to the student onboarding contract (`web/docs/api/student-onboarding.md#joining-an-academy` and `student-onboarding.openapi.yaml`, web commit `9b73e9a7`). Product rules: the owner-approved student specification (`mobile/docs/student/screens.md`, Authentication and joining, steps 1, 4, 5 and 7, with `join.png`, `scan-invite.png`, `invitation.png` and `empty.png`), not yet on this branch.

## Invitations in

| Source | Handling |
| --- | --- |
| OS link (`edra-student://invite/...`, cold launch or running) | `LinkIntake` (see [infrastructure](infrastructure.md#deep-links-and-pending-invitations)) |
| `https://<configured origin>/invite/student/<token>`, `/invite/booking/<token>[/join]` | Accepted only on the host of `EXPO_PUBLIC_EDRA_API_ORIGIN` (the student origin), via `trustedInvitationHosts`. HTTPS only; port 443 implied, another explicit port must match |
| QR scan (`ScanInvitation` route) and paste (`PasteInvitationSheet`) | `LinkIntake.accept(text)` answers `accepted`, `invalid`, `unsupported` or `storageFailed` directly |

Scanned or pasted text is parsed, never opened or fetched; an unrecognised code or another site's link is reported (`Use an Edra invitation link.`) and nothing else happens. Recognising an invitation never joins: it becomes the pending invitation (secure storage, 30 days) and replaces any earlier one. Requests send the parsed `{ kind, token }` reference, never the raw text. Universal links and Android App Links remain unconfigured (they need hosted association files).

## Preview

`POST /api/v1/student/invitations/preview` goes through `PublicApiClient` without credentials, signed in or out (`AppServices.invitations.preview`). It shows the academy artwork (`banner_artwork`, else `icon`, tinted by `banner_color`), name and open year (`Academic year 2026–27`; omitted when `null`).

- **Signed out** with a pending invitation, the root shows the preview (`SignedOutInvitation`) with **Sign in**, **Create account** and a close button that cancels the invitation. Invalid (`404 INVITATION_INVALID`) shows the error; other failures offer **Try again**. Sign-in, account creation, recovery and sign-out keep the invitation; it returns after setup.
- **Signed in** after setup, the same preview heads the joining screen while the resolution loads. An invalid preview ends the flow and clears the invitation, ignoring any late resolution.

## Routing after setup

`RootScreen` renders `JoiningRoot` as `SetupHost`'s `complete(next)`, one per account scope. `postSetupDestination` decides:

| Destination | Shown |
| --- | --- |
| `invitation` (any pending invitation, even with an academy) | `JoinHost` → `JoinScreen` |
| `joinOptions` (`join`, no invitation) | **Join an academy**: Scan QR code, Paste invite link, **Skip for now**, Sign out |
| after Skip for now | `EmptyLanding`: date, **Join your first academy** with Scan QR code and Paste invite link, Sign out. No tabs, ID, academy filter or search |
| `home` (`done`, or just connected) | The temporary `SignedInScreen` placeholder until Phase 3 Home |

Skip lasts for the account's signed-in session (memory only). An invalid or unkeepable OS link received meanwhile shows on the join options and empty landing.

## Resolution and confirmation

`JoinHost` owns one `JoinFlow` (`src/features/joining/joinFlow.ts`) per account scope and pending invitation (kind, receipt time and token prefix): a newer invitation or another account gets a new flow, and answers for an ended scope, a disposed flow or a superseded request are dropped. `POST …/resolution` (bearer, read only) routes by `result`:

| `result` | Shown |
| --- | --- |
| `existing` | **Is this you?** with the academy record's name, student code (only when issued), level, track and group. **Connect** sends `intent: connect` with the reviewed opaque `confirmation`. **This isn't me** shows staff guidance and sends nothing |
| `enroll` | The `enrollment` handoff (milestone 08). Without it: a safe exit with staff guidance |
| `connected` | Already connected: opens the academy (`JoinedAcademy.alreadyConnected`) |
| `staff_help` (`archived`, `conflict`, `details` = mismatch), `level_unavailable`, `closed`, `unavailable` | Safe exit with staff contact guidance; nothing was created, no way around it |
| `form` | First-time booking: **Open booking form** opens `{configured origin}/invite/booking/{token}` built by the app (`bookingFormUrl`), never a scanned URL |
| `invalid` | Error; the invitation is cleared |
| `setup_required`, `unverified` | **Continue setup** remounts setup to re-read the trusted status (never automatic, so a disagreement can't loop) |
| `403 ACCOUNT_PHONE_UNVERIFIED`, `403 STUDENT_ACCOUNT_REQUIRED` | Blocked with **Sign out** |

While an existing-record connection has an unknown outcome, the student can retry or sign out and keep the invitation. Otherwise the joining screen offers **Scan another** / **Paste link** (replacement) and a close button (cancel, clears the invitation only if it is still the same one, `clearIfPending`).

`POST …/completion` carries the reference, the intent and the unchanged `confirmation` (validated as 64 hex characters; for enrollment, UUID or `null` track and group) and nothing else; the contract takes no `Idempotency-Key`. Only `result: connected` is success. A lost answer or `5xx` keeps the reviewed record and **Try again** repeats the identical request; the outcome is never assumed. `409 ENTRY_CHANGED` shows `details.state` with `Your academy record changed. Check the details again.` and the next Connect uses its new confirmation. `group_full`, `invalid_choice` and `changed` after a completion resolve again and keep `lastChoice`. The invitation is cleared after `connected` or `invalid` only; retryable and exit states keep it until the student cancels.

## Handoffs to milestone 08

- `enrollment?: (flow: JoinFlow) => ReactNode` on `JoiningRoot`: `flow.enrollment` is the typed `EnrollmentOffer` (academy, `returning`, `programs` with groups, slots, `full` and `seats_left`, `groupOptional`, invitation `kind`), `flow.enroll({ trackId, groupId })` confirms with the reviewed confirmation, and `flow.lastChoice`, `flow.notice` and `flow.error` drive re-selection after a full group or changed choices.
- `welcome?: (joined: JoinedAcademy, done) => ReactNode`: called only after server acknowledgment. Without it, `JoinedScreen` shows a static acknowledgment with **Continue** to the Home placeholder.

## Camera

`expo-camera` `58.0.15` (pinned; `npx expo install` chose the SDK 58 version) provides `CameraView` QR decoding (`barcodeTypes: ["qr"]`) on iOS and Android. The config plugin sets `NSCameraUsageDescription`, no microphone description, `android.permission.CAMERA` and no `RECORD_AUDIO` (still removed via `blockedPermissions`); `npm run prebuild:verify` checks all four. The scanner asks once when undetermined; denied offers **Allow camera** or, when the system won't ask again, **Open Settings**, plus **Paste invite link**. A mount error says the camera is unavailable. Scanning pauses while the paste sheet is open, the route is covered or the app is inactive; each unrecognised value is reported once, compared only in memory and never logged.

## Development preview

**Camera preview** under **Joining preview** opens the native scanner. A recognized scan or paste opens a synthetic existing record. The preview keeps the scanned invitation in memory only and never contacts a service.

**Joining preview** in the developer menu lists scenarios (signed-out preview and invalid, join options and skip, existing with or without a code, a record that changes before confirming, a lost confirmation, already connected, enrollment handoff, archived, conflicting and mismatched records, closed, level not offered, first-time booking, invalid, a failed resolution). They run the production screens over `PreviewJoinService` (`src/dev/previewJoin.ts`), a preview account scope and a separate in-memory `LinkIntake` seeded with the synthetic sample invite. Scan receives the sample instead of opening the camera, and the booking form is never opened. Nothing reaches a service, the session or the real pending invitation. `npm run export:verify` fails if any scenario label, the preview academy, origin or code ships in a production bundle, and requires the joining endpoints and screens.

## Verification

`npm test` covers join-state decoding (strict per-result fields, malformed confirmations, unknown reasons), completion bodies, error mapping (`ENTRY_CHANGED` with its state, staff accounts, invalid references, lost answers), refusal to send constructed confirmations or foreign ids, the flow (explicit confirmation, identical retry after a lost answer, entry changes, already connected, every safe exit, invalid previews beating late resolutions, re-resolution with the last choice, ended scopes, setup and blocked routing, disputes), trusted hosts, the booking form URL, scan and paste acceptance, and clearing only the same invitation. Static checks do not cover real QR decoding, camera permission prompts and Settings round trips, the scanner's lifecycle on devices, or the endpoints against a deployed backend (the contract lists them as source support only; reviewed completion needs migration `20261225120000`). Verify these on iOS and Android devices against an authorized environment.
