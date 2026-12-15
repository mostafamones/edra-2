# Joining an academy

After [student setup](setup.md), a student joins an academy from an invitation: a validated link opened from the OS, a scanned QR code or a pasted link. The academy is previewed before sign-in, the trusted service decides the path, and only an explicit confirmation connects. New and returning participation choose a track and group, an acknowledged connection plays the academy welcome, and the selected academy opens. Bound to the student onboarding contract (`web/docs/api/student-onboarding.md#joining-an-academy` and `#handoff`, and `student-onboarding.openapi.yaml`, web commit `9b73e9a7`). Product rules: the owner-approved student specification (`mobile/docs/student/screens.md`, Authentication and joining, steps 1 and 4–7, `states.md` and `integration.md`, with `join.png`, `scan-invite.png`, `invitation.png`, `connection.png`, `groups.png`, `welcome.png` and `empty.png`), not yet on this branch.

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
| `home` (`done`, or just connected) | The [academy landing](#academy-landing) |

Skip lasts for the account's signed-in session (memory only). An invalid or unkeepable OS link received meanwhile shows on the join options and empty landing.

## Resolution and confirmation

`JoinHost` owns one `JoinFlow` (`src/features/joining/joinFlow.ts`) per account scope and pending invitation (kind, receipt time and token prefix): a newer invitation or another account gets a new flow, and answers for an ended scope, a disposed flow or a superseded request are dropped. `POST …/resolution` (bearer, read only) routes by `result`:

| `result` | Shown |
| --- | --- |
| `existing` | **Is this you?** with the academy record's name, student code (only when issued), level, track and group. **Connect** sends `intent: connect` with the reviewed opaque `confirmation`. **This isn't me** shows staff guidance and sends nothing |
| `enroll` | [Enrollment](#enrollment): track (only when needed) and group |
| `connected` | Already connected: opens that academy directly, without the welcome (`JoinedAcademy.alreadyConnected`) |
| `staff_help` (`archived`, `conflict`, `details` = mismatch), `level_unavailable`, `closed`, `unavailable` | Safe exit with staff contact guidance; nothing was created, no way around it |
| `form` | First-time booking: **Open booking form** opens `{configured origin}/invite/booking/{token}` built by the app (`bookingFormUrl`), never a scanned URL |
| `invalid` | Error; the invitation is cleared |
| `setup_required`, `unverified` | **Continue setup** remounts setup to re-read the trusted status (never automatic, so a disagreement can't loop) |
| `403 ACCOUNT_PHONE_UNVERIFIED`, `403 STUDENT_ACCOUNT_REQUIRED` | Blocked with **Sign out** |

While an existing-record connection has an unknown outcome, the student can retry or sign out and keep the invitation. Otherwise the joining screen offers **Scan another** / **Paste link** (replacement) and a close button (cancel, clears the invitation only if it is still the same one, `clearIfPending`).

`POST …/completion` carries the reference, the intent and the unchanged `confirmation` (validated as 64 hex characters; for enrollment, UUID or `null` track and group) and nothing else; the contract takes no `Idempotency-Key`. Only `result: connected` is success. A lost answer or `5xx` keeps the reviewed record and **Try again** repeats the identical request; the outcome is never assumed. `409 ENTRY_CHANGED` shows `details.state` (`Your academy record changed. Check the details again.`, or `The choices changed. Check them again.` for an enrollment offer) and the next Connect or Join uses its new confirmation. `group_full`, `invalid_choice` and `changed` after a completion resolve again and keep `lastChoice`. The invitation is cleared after `connected` or `invalid` only; retryable and exit states keep it until the student cancels.

## Enrollment

`enroll` is new (`returning: false`) or returning participation. `EnrollmentScreen` (`src/features/joining/EnrollmentScreen.tsx`) renders it through `JoiningRoot`'s `enrollment` seam, over the flow's `EnrollmentDraft` (`enrollment.ts`), which survives refreshes.

- The account level is fixed: shown under the academy name (`Second Secondary · Science`), never chosen. `programs` all belong to it.
- **Choose your track** appears only when the level has several tracks; tapping one continues to the groups, and Back returns. One program skips the step.
- **Choose your group** lists the program's groups with their weekly schedule (`Sun & Tue · 4:30 PM · Hall 1`, academy local time, one location shown when all slots share it) and capacity (`3 seats left`, `Full`; unlimited shows nothing). Full groups (`full` or `seats_left: 0`) are disabled. **No group** is offered only when `group_optional` (ordinary invites; booking links when booking settings allow). A level without groups joins without one when permitted; otherwise, like an offer with no open group and no permitted no-group, it shows `No group has room right now. Contact the academy.` and only Cancel.
- Nothing is selected implicitly except the only track, or no group when the level has none. **Join academy** (**Rejoin academy** when `returning`) sends `intent: enroll` with the reviewed confirmation, the track and the group: there is no further review or staff approval step. The server keeps the returning identity and participation type.
- A lost answer locks the choice and cancellation. **Try again** repeats the identical request. Signing out preserves the invitation. `group_full`, `invalid_choice` and `changed` resolve again in place (the choices stay on screen, disabled, while `flow.refreshing`). `sync` keeps the track if still offered and the group if it still has room, else names it (`Group A is full. Choose another group.`, or that the group or track is no longer offered). `ENTRY_CHANGED` applies `details.state` the same way without another resolution.

## Welcome

Only after the server answers `connected` to this student's completion, `WelcomeScreen` (`src/features/academy/`) shows the academy artwork from the invitation preview (banner, else icon, and tint), **Welcome to** and the academy name, and the Edra wordmark. The artwork settles in (fade and scale, 700 ms), the text follows, and the academy opens after 2.4 s or on tap. Reduced motion (read before anything starts) shows the same frame statically for 1.4 s. Only opacity and transforms animate, so the layout never moves; VoiceOver and TalkBack announce `Welcome to <academy>`. `JoiningRoot`'s `welcome` seam can replace it. An already connected academy, a `done` launch and a reload never play it. If the first evidence of connection is a resolution after restart or `ENTRY_CHANGED`, the app opens the academy directly because it cannot attribute the connection to this attempt. Switching academies or retrying a failed load does not replay the entrance.

## Academy landing

`AcademyHost` and `AcademyLandingModel` (`src/features/academy/`) show the selected academy for a connected account over `AppServices.academies` (`src/api/academies.ts`, bearer):

- `GET /api/v1/student/academies` lists connected academies. The landing opens the academy just joined (or last chosen this session, memory only), else the first. With several, the header name opens an **Academies** sheet to switch; one academy shows its name. No connected academy shows the empty landing.
- `GET /api/v1/student/academies/{academyId}` (listed UUIDs only; an answer for another academy is unreadable) shows the open year, the academy artwork banner, the access state (`not_started`: registered before teaching starts; `suspended`; `no_current_year`; nothing for `active`) and the current-year record's name, level, track and group.
- **Join another academy** (Scan QR code, Paste invite link) and **Sign out** stay available. A joined academy reloads the list and opens.
- Layout-matched skeletons while loading; `Couldn't load your academies.` with **Try again**; a disconnected academy (404) reloads the list; staff accounts and unverified numbers are blocked with Sign out. A newer selection drops a late answer for the previous academy, and nothing commits after the account scope ends.

This is a minimal Phase 2 landing: no Home content, tabs, search, ID or academy filter. After the welcome, its sections stage in (`Reveal`, 70 ms apart, 320 ms fade and 12 pt rise; none under reduced motion) in `LANDING_STAGES` order (`src/features/academy/motion.ts`): header, greeting (year), hero, daily (access and record), records (join actions), navigation. **Future animation seam:** Phase 3 Home places its greeting, hero, daily rows, records and navigation in the same stages, so the welcome-to-Home transition needs no other change.

## Camera

`expo-camera` `58.0.15` (pinned; `npx expo install` chose the SDK 58 version) provides `CameraView` QR decoding (`barcodeTypes: ["qr"]`) on iOS and Android. The config plugin sets `NSCameraUsageDescription`, no microphone description, `android.permission.CAMERA` and no `RECORD_AUDIO` (still removed via `blockedPermissions`); `npm run prebuild:verify` checks all four. The scanner asks once when undetermined; denied offers **Allow camera** or, when the system won't ask again, **Open Settings**, plus **Paste invite link**. A mount error says the camera is unavailable. Scanning pauses while the paste sheet is open, the route is covered or the app is inactive; each unrecognised value is reported once, compared only in memory and never logged.

## Development preview

**Camera preview** under **Joining preview** opens the native scanner. A recognized scan or paste opens a synthetic existing record. The preview keeps the scanned invitation in memory only and never contacts a service.

**Joining preview** in the developer menu lists scenarios:

- Invitations and records: signed-out preview and invalid, join options and skip, existing with or without a code, a record that changes before confirming (409), a lost confirmation, already connected, archived, conflicting and mismatched records, closed, level not offered, first-time booking, invalid, a failed resolution.
- Enrollment: choose a group (Group A with 3 seats, unlimited Group B, full Group C, No group), track then group (Science and Arts), returning (Rejoin academy), booking link with a required group, no groups, a group that fills while joining (choose Group A: it fills, Group B still joins), an offer that changes before joining (409 with a renamed group and new confirmation), a join answer lost once.
- Success and motion: every successful scenario plays the welcome, then opens the landing with the preview academy staged in. **Joined: reduced-motion welcome** forces the static welcome and no staging (or turn on the system Reduce Motion / Remove animations setting).
- Landing: one academy, two academies (switch through the header), registered before teaching starts, suspended, and a list that fails once.

They run the production screens over `PreviewJoinService` and `PreviewAcademiesService` (`src/dev/previewJoin.ts`), a preview account scope and a separate in-memory `LinkIntake` seeded with the synthetic sample invite. A completed preview join connects the preview academy. Scan receives the sample instead of opening the camera, and the booking form is never opened. **Setup preview** continues to the same screens after setup (join options, or the connected preview academy for “Setup already complete”). Nothing reaches a service, the session or the real pending invitation. `npm run export:verify` fails if any scenario label, preview academy, group, origin or code ships in a production bundle, and requires the joining, enrollment, welcome and landing strings and the academies endpoint.

## Verification

`npm test` covers the enrollment draft (track only when needed, no implicit choice, full groups, required and optional groups, levels without groups, keeping or naming choices across refreshes, labels), enrollment through the flow (identical retry after a lost answer, a full group refreshed in place, `ENTRY_CHANGED` with a new confirmation and no extra resolution, the welcome artwork), the academies contract (bearer GETs, strict decoding, answers for another academy, failure mapping, refusing non-UUID ids), the landing model (preferred academy, empty, failure and retry, blocked accounts, late answers after switching, disconnected academies, ended scopes) and motion timing. It also covers join-state decoding (strict per-result fields, malformed confirmations, unknown reasons), completion bodies, error mapping (`ENTRY_CHANGED` with its state, staff accounts, invalid references, lost answers), refusal to send constructed confirmations or foreign ids, the flow (explicit confirmation, identical retry after a lost answer, entry changes, already connected, every safe exit, invalid previews beating late resolutions, re-resolution with the last choice, ended scopes, setup and blocked routing, disputes), trusted hosts, the booking form URL, scan and paste acceptance, and clearing only the same invitation. Static checks do not cover the rendered enrollment, welcome animation or landing on devices (layout, Dynamic Type, VoiceOver and TalkBack, reduced motion), real QR decoding, camera permission prompts and Settings round trips, the scanner's lifecycle on devices, or the endpoints against a deployed backend (the contract lists them as source support only; reviewed completion needs migration `20261225120000`). Verify these on iOS and Android devices against an authorized environment.
