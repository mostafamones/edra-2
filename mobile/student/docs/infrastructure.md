# Edra Student app infrastructure

Navigation, deep link intake, session lifecycle and API transport under `src/`. These modules contain no feature screens, Home or student endpoints; [sign-in](authentication.md) builds on them. Later milestones build on them. Follow the [native guidance](../../AGENTS.md) and the [companion API reference](../../docs/api.md) conventions for bearer requests.

## Process services

`src/services.tsx` creates the process-wide services once and provides them through `ServicesProvider`:

| Service | Configured build | Unconfigured build |
| --- | --- | --- |
| `session` (`SessionController`) | Restores the stored Supabase session at launch | State `unconfigured`, no auth client |
| `api` (`ApiClient`) | Bearer transport to `EXPO_PUBLIC_EDRA_API_ORIGIN` | `null` |
| `publicApi` (`PublicApiClient`) | Credential-free transport for public endpoints (signup, recovery, invitation preview) | `null` |
| `registration` (`ProductionRegistrationService`) | Account creation and recovery ([authentication](authentication.md#integration)) | `null` |
| `setup` (`ApiSetupService`) | Student setup over `api` ([setup](setup.md#integration)) | `null` |
| `invitations` | Credential-free preview over `publicApi`, bearer resolution and confirmation over `api` (`ApiJoinService`) and the configured origin ([joining](joining.md)) | `null` |
| `studentIds` (`ApiStudentIdsService`) | The student's academy IDs over `api`, read per visit and never stored ([student ID](id.md#contract-and-decoding)) | `null` |
| `links` (`LinkIntake`) | Deep link, scan and paste intake and the pending invitation; HTTPS links trusted only on the configured origin | Same, no HTTPS hosts |

`src/config.ts` revalidates the public values inlined at bundle time. `src/environment.ts` parses URLs without the partial React Native `URL` class, so the same checks run in Node and Hermes.

## Navigation

`src/navigation/RootNavigator.tsx` hosts one React Navigation native stack (`react-native-screens`: `UINavigationController` on iOS, fragments with system back on Android). The theme comes from the semantic tokens, so bars match the true-black dark canvas. `src/navigation/routes.ts` types every route and its params. Params carry identifiers only.

- Production registers `Bootstrap`, rendered by `RootScreen`, plus `CreateAccount` and `RecoverPassword` above it. `Bootstrap` shows the title and session status (restoration through `LoadingState`, a `Try again` `InlineFeedback`, signing out), sign-in while signed out (after an invitation's preview when one is pending), and for a signed-in account [student setup](setup.md) followed by [joining](joining.md); the two flows are linked whenever a registration service is bound, which every configured build has ([authentication](authentication.md)).
- Production also registers `ScanInvitation`, the full-screen QR scanner ([joining](joining.md#camera)), and `StudentId` (`{ academyId }`), the [student ID](id.md) above Home.
- Development (`__DEV__`) also registers `DevHub` (initial route), `DevGallery`, `DevRouteProbe`, `DevInvitation`, `DevSignIn`, `DevCreateAccount`, `DevRecoverPassword`, `DevSetupScenarios`, `DevSetup`, `DevJoinScenarios`, `DevJoin`, `DevStudentIdScenarios`, `DevStudentId`, `DevLessonsScenarios` and `DevLessons`. They load through a `__DEV__`-guarded `require` of `src/dev/developmentScreens.tsx`; Metro folds it away in production, so release bundles contain no developer screens or sample tokens. `npm run export:verify` checks both platform exports for them.
- The container receives no `linking` config. Deep links are routed from typed intake events via `routeForIntake`, so invitation tokens never enter navigation state.

## Deep links and pending invitations

`src/links/deepLinks.ts` accepts only these shapes and never fetches a URL:

| Link | Result |
| --- | --- |
| `edra-student://invite/student/<token>` or `edra-student:///invite/student/<token>` | Student invite |
| `edra-student://invite/booking/<token>` and `.../join` | Booking link |
| `https://<trusted host>/invite/...` with the same paths | Same, only for the configured student origin's host (`trustedInvitationHosts(EXPO_PUBLIC_EDRA_API_ORIGIN)`; none when unconfigured) |

Tokens must match the web's shape (43 base64url characters). A malformed token on an invitation path is `invalid`. Every other URL is `unsupported` and ignored, including the dev client's launcher URLs, other schemes and hosts, credentials, unknown paths and URLs over 2,048 characters. Query strings and fragments are ignored.

`LinkIntake` subscribes to `Linking` before reading the initial URL, so no link is missed. All intake work is serialized. The stored invitation and the cold-launch URL are processed first, once per instance; running links received during startup wait for them and then win as the newer links. A running delivery of the cold-launch URL itself during startup is processed once. After `stop()`, `start()` resubscribes without replaying the cold-launch URL. Running links are processed in arrival order. A recognised invitation replaces the pending one in `PendingInvitationStore`, which stores it in secure storage for 30 days to match the web's pending invite cookie. The invitation survives restarts, sign-in and account setup. It is cleared only by `clearPending()` (consumed or cancelled), a newer link or expiry. It is a device-level intent: opening a link never joins, and the trusted service resolves it for whichever account confirms. Displays use `redactToken`. Never log URLs or tokens.

`accept(text)` handles a scanned QR value or pasted link the same way and answers the outcome directly; `clearIfPending(invitation)` clears only that same invitation, so finishing an older one never discards a newer link. Production never navigates on an intake event: the root renders the invitation's preview or [joining](joining.md) wherever the student returns, so creation, recovery and the scanner keep their place. Development opens `DevInvitation` for outcomes received while the developer hub is showing. Universal links and Android App Links are not configured: they need hosted association files on the web origin.

## Session and secure storage

`src/auth/supabaseAuthority.ts` creates the only Supabase auth client in the process, the single refresh authority. It uses `processLock`, `detectSessionInUrl: false` and auto-refresh only while the app is `active`. It reports identity changes it observes, such as a rejected background refresh, and ignores recovery sessions. Reports are delivered outside the SDK's lock and coalesced to the newest identity, so a stale event is never replayed after a newer one. Errors are classified by type and server code in `classify.ts`.

Credentials use `expo-secure-store` through `chunkedSecureStorage` under the student-only key `edra-student-auth-session`. iOS Keychain items use `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, so backups never restore them to another device. On Android, the config plugin's `configureAndroidBackup` excludes SecureStore preferences from Auto Backup and device transfer. `npm run prebuild:verify` checks the manifest and the library's rules. Keychain items can outlive an iOS reinstall on the same device.

`SessionController` states: `unconfigured`, `restoring`, `restoreFailed` (credentials kept, retry offered), `ending` (the previous account is being torn down; no account is exposed), `signedOut`, `authenticated`. Each authenticated account owns an `AccountScope`:

- Sign-out, a definitive rejection or a different user is a transition. It ends the scope immediately, which aborts the scope's requests so late responses cannot commit, and enters `ending`. Transitions then run one at a time, in order: a sign-out clears credentials through the authority, then the `onAccountEnd` cleanups run one at a time (account caches and pending inputs register here). Only then is the next account or `signedOut` exposed. When transitions overlap (rapid account changes, a sign-out during a switch, SDK events), every earlier cleanup still finishes first and only the newest result is exposed. An event that matches the pending result is ignored, so a user sign-out and the SDK's own sign-out event clear credentials once.
- Cleanups must settle. A cleanup requests a sign-out through the `requests` argument it receives, which never waits. `signOut()` always resolves only once its result is exposed, including when it is called from outside while a cleanup is running.
- A sign-out that clears credentials ignores later identity events until an account is established again, so a stale refresh event of the signed-out account cannot bring it back.
- `signOutFrom(scope)` ignores a late 401 from an earlier account. Restore results that arrive after any transition are discarded.
- `signOut()` on the authority leaves removal to supabase-js, which deletes the stored session under its lock. Only if the SDK returns an error or throws does `localSignOut` remove it, under the same lock, and only when the stored session still has the same `session_id` (a refreshed token of the same login still matches). A session stored by a newer sign-in is never deleted. The authority runs every session write through one mutation queue, so no session (not even the same user's new login) can be stored between the snapshot and the SDK's removal. If the stored session can't be read, nothing is deleted.
- `signIn()` calls the authority and then establishes the returned account explicitly through the transition queue (see [authentication](authentication.md)). Observed identities are ignored while it runs.

## API transport

`src/api/client.ts` (`ApiClient`) is bearer-only. It sends `credentials: "omit"` and gets the current token per request. Every request requires the owning `AccountScope` and accepts an optional caller `AbortSignal`.

- One forced refresh and retry after an actual 401 reuses the method, body and `Idempotency-Key`. Concurrent forced refreshes for the same `AccountScope` share one call. A refresh is never shared with another scope, and its slot is released only by the refresh that owns it. An earlier account's refresh token or rejection therefore can't reach a later account: the earlier request is `cancelled`, and only its own scope can be signed out. A second 401 or a rejected session is `unauthenticated` and calls `onUnauthenticated(scope)`, which signs out only if that scope is current. Nothing else is retried automatically.
- `ApiError.kind` is one of `unauthenticated`, `forbidden` (clear protected data), `network` (credentials kept, including timeouts), `rejected` (with `ApiFailure`: status, stable code, message, request id, `Retry-After`, details), `unreadable` (bad 2xx or failed `decode`) and `cancelled` (caller, ended scope or discarded refresh; not a failure to show).
- `outcomeUnknown` marks a mutation that may have committed: it was sent but the response was lost, cancelled or unreadable. Reconcile with trusted status, then retry with the same `IdempotencyKey` (`newIdempotencyKey()`) and identical payload. Never infer success or failure from a timeout.
- Paths are relative to the configured origin. Absolute or scheme-relative URLs, dot segments, encoded separators and inline queries are rejected before a token is read. Build dynamic paths with `apiPath(...)` and pass `query` separately.
- Request ids and idempotency keys come from `expo-crypto` `randomUUID`.

Use `LatestRequest` (`src/core/scope.ts`) for screen load slots. `begin()` aborts the previous ticket's signal and makes it permanently not current, so only the newest request commits. `cancel()` does the same without starting a request (screen closed or context changed). Pass `ticket.signal` as the request's `signal` and still check `isCurrent()` before committing. `linkSignals` (used per request) aborts with the first input's reason. `dispose()` detaches every listener, so the long-lived scope signal doesn't accumulate them.

## Developer routes

Development builds open **Developer** (`DevHub`):

- **Navigation**: Component gallery, Push route probe (native push/pop, back gesture and Android back, limited to depth 8), Production flow (the real root against the configured project; its **Developer menu** button returns), Sign-in preview (the production sign-in screen over local outcomes, with a Light/Dark switch), Create account preview and Recovery preview (the production flows over a deterministic synthetic service; see [authentication](authentication.md#verification)), Setup preview (starting states for the production setup screens over a preview service; see [setup](setup.md#verification)), Joining preview ([joining](joining.md)) Student ID preview ([student ID](id.md#development-preview)) Lessons preview ([Lessons library](lessons.md#development-preview)) and Player preview ([lesson player](player.md#development-preview)).

- **Navigation**: Component gallery, Push route probe (native push/pop, back gesture and Android back, limited to depth 8), Production flow (the real root against the configured project; its **Developer menu** button returns), Sign-in preview (the production sign-in screen over local outcomes, with a Light/Dark switch), Create account preview and Recovery preview (the production flows over a deterministic synthetic service; see [authentication](authentication.md#verification)), Setup preview (starting states for the production setup screens over a preview service; see [setup](setup.md#verification)), Joining preview ([joining](joining.md)) Student ID preview ([student ID](id.md#development-preview)) Lessons preview ([Lessons library](lessons.md#development-preview)) and Lesson access preview ([lesson access actions](lesson-access.md#development-preview)).
- **Deep links**: Pending invitation opens the inspector. Each sample (student invite, booking join link, malformed invite, unrelated dev-client URL) runs through the real intake when tapped. **Via OS** is a separate button beside each row (its own screen reader element) and opens the link through `Linking.openURL` for the full system round trip. The sample tokens are synthetic (`src/dev/samples.ts`).
- **Session**: Configuration status, session state with a truncated user id, Retry restore and Sign out when applicable.

From a shell, with the development client installed:

```sh
xcrun simctl openurl booted "edra-student://invite/student/devStudentInvite_0000000000000000000000000A"
adb shell am start -W -a android.intent.action.VIEW -d "edra-student://invite/booking/devBookingLink_00000000000000000000000000B0/join" com.mostafamones.edra.student
```

## Verification

Keep local ad hoc signing enabled when testing secure storage in the iOS Simulator. With `xcodebuild`, use the simulator SDK and `CODE_SIGN_IDENTITY=-`. Setting `CODE_SIGNING_ALLOWED=NO` can leave the app able to launch but unable to save an invitation in Keychain. No distribution identity is required.

In the development menu, select Student invite, relaunch, check that Pending invitation still displays the redacted student invite, then clear it. Confirm the empty state before changing accounts or testing another link.

`npm test` covers environment parsing, Egyptian phone normalization, sign-in validation, outcomes and session transitions, password-only session acceptance, routes, deep link parsing, pending invitation persistence and expiry, intake ordering (cold launch before running links, duplicates, restart), serialized session transitions and isolation, guarded local sign-out, `LatestRequest` and `linkSignals`, secure storage chunking, error classification, the Android sheet stack, and the API client: per-scope refresh, retry key reuse, typed errors, cancellation, scope isolation, timeouts and path safety. `npm run export:verify` exports both platforms and fails if a production bundle contains developer screens, sample tokens or preview passwords, or lacks the sign-in screen. Static checks do not cover sheet presentation, swipe dismissal and keyboard placement, native transitions, back gestures, Keychain/Keystore behavior, cold-launch and running link delivery or Supabase against a real project. Verify these on iOS and Android devices.
