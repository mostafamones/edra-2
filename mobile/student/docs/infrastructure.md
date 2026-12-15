# Edra Student app infrastructure

Navigation, deep link intake, session lifecycle and API transport under `src/`. These modules contain no feature screens, sign-in flow, Home or student endpoints. Later milestones build on them. Follow the [native guidance](../../AGENTS.md) and the [companion API reference](../../docs/api.md) conventions for bearer requests.

## Process services

`src/services.tsx` creates the process-wide services once and provides them through `ServicesProvider`:

| Service | Configured build | Unconfigured build |
| --- | --- | --- |
| `session` (`SessionController`) | Restores the stored Supabase session at launch | State `unconfigured`, no auth client |
| `api` (`ApiClient`) | Bearer transport to `EXPO_PUBLIC_EDRA_API_ORIGIN` | `null` |
| `links` (`LinkIntake`) | Deep link intake and pending invitation | Same |

`src/config.ts` revalidates the public values inlined at bundle time. `src/environment.ts` parses URLs without the partial React Native `URL` class, so the same checks run in Node and Hermes.

## Navigation

`src/navigation/RootNavigator.tsx` hosts one React Navigation native stack (`react-native-screens`: `UINavigationController` on iOS, fragments with system back on Android). The theme comes from the semantic tokens, so bars match the true-black dark canvas. `src/navigation/routes.ts` types every route and its params. Params carry identifiers only.

- Production registers only `Bootstrap`, which shows the title. A configured build also shows session restoration through `LoadingState` and a `Try again` `InlineFeedback`.
- Development (`__DEV__`) also registers `DevHub` (initial route), `DevGallery`, `DevRouteProbe` and `DevInvitation`.
- The container receives no `linking` config. Deep links are routed from typed intake events via `routeForIntake`, so invitation tokens never enter navigation state.

## Deep links and pending invitations

`src/links/deepLinks.ts` accepts only these shapes and never fetches a URL:

| Link | Result |
| --- | --- |
| `edra-student://invite/student/<token>` or `edra-student:///invite/student/<token>` | Student invite |
| `edra-student://invite/booking/<token>` and `.../join` | Booking link |
| `https://<trusted host>/invite/...` with the same paths | Same, only for hosts passed in `trustedHosts` (none yet) |

Tokens must match the web's shape (43 base64url characters). A malformed token on an invitation path is `invalid`. Every other URL is `unsupported` and ignored, including the dev client's launcher URLs, other schemes and hosts, credentials, unknown paths and URLs over 2,048 characters. Query strings and fragments are ignored.

`LinkIntake` subscribes to `Linking` before reading the initial URL. It processes URLs in arrival order. A recognised invitation replaces the pending one in `PendingInvitationStore`, which stores it in secure storage for 30 days to match the web's pending invite cookie. The invitation survives restarts, sign-in and account setup. It is cleared only by `clearPending()` (consumed or cancelled), a newer link or expiry. It is a device-level intent: opening a link never joins, and the trusted service resolves it for whichever account confirms. Displays use `redactToken`. Never log URLs or tokens.

Production keeps the invitation pending on the bootstrap until joining screens exist. Development opens `DevInvitation` for each outcome. Universal links and Android App Links are not configured: they need hosted association files on the web origin.

## Session and secure storage

`src/auth/supabaseAuthority.ts` creates the only Supabase auth client in the process, the single refresh authority. It uses `processLock`, `detectSessionInUrl: false` and auto-refresh only while the app is `active`. It reports identity changes it observes, such as a rejected background refresh, and ignores recovery sessions. Errors are classified by type and server code in `classify.ts`.

Credentials use `expo-secure-store` through `chunkedSecureStorage` under the student-only key `edra-student-auth-session`. iOS Keychain items use `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, so backups never restore them to another device. On Android, the config plugin's `configureAndroidBackup` excludes SecureStore preferences from Auto Backup and device transfer. `npm run prebuild:verify` checks the manifest and the library's rules. Keychain items can outlive an iOS reinstall on the same device.

`SessionController` states: `unconfigured`, `restoring`, `restoreFailed` (credentials kept, retry offered), `signedOut`, `authenticated`. Each authenticated account owns an `AccountScope`:

- Sign-out, a definitive rejection or a different user ends the scope **before** clearing credentials. This aborts the scope's requests, so late responses cannot commit. Then `onAccountEnd` cleanups run (account caches and pending inputs register here).
- `signOutFrom(scope)` ignores a late 401 from an earlier account. Restore results that arrive after a sign-out are discarded.
- A sign-in flow only has to call the authority; the observed identity authenticates the controller.

## API transport

`src/api/client.ts` (`ApiClient`) is bearer-only. It sends `credentials: "omit"` and gets the current token per request. Every request requires the owning `AccountScope` and accepts an optional caller `AbortSignal`.

- One forced refresh and retry after an actual 401 reuses the method, body and `Idempotency-Key`. Concurrent forced refreshes share one call. A second 401 or a rejected session is `unauthenticated` and calls `onUnauthenticated(scope)`, which signs out only if that scope is current. Nothing else is retried automatically.
- `ApiError.kind` is one of `unauthenticated`, `forbidden` (clear protected data), `network` (credentials kept, including timeouts), `rejected` (with `ApiFailure`: status, stable code, message, request id, `Retry-After`, details), `unreadable` (bad 2xx or failed `decode`) and `cancelled` (caller, ended scope or discarded refresh; not a failure to show).
- `outcomeUnknown` marks a mutation that may have committed: it was sent but the response was lost, cancelled or unreadable. Reconcile with trusted status, then retry with the same `IdempotencyKey` (`newIdempotencyKey()`) and identical payload. Never infer success or failure from a timeout.
- Paths are relative to the configured origin. Absolute or scheme-relative URLs, dot segments, encoded separators and inline queries are rejected before a token is read. Build dynamic paths with `apiPath(...)` and pass `query` separately.
- Request ids and idempotency keys come from `expo-crypto` `randomUUID`.

Use `LatestRequest` (`src/core/scope.ts`) for screen load slots so only the newest request commits after navigation or a context change.

## Developer routes

Development builds open **Developer** (`DevHub`):

- **Navigation**: Component gallery, Push route probe (native push/pop, back gesture and Android back, limited to depth 8), Production bootstrap (its **Developer menu** button returns).
- **Deep links**: Pending invitation opens the inspector. Each sample (student invite, booking join link, malformed invite, unrelated dev-client URL) runs through the real intake when tapped. **Via OS** opens it through `Linking.openURL` for the full system round trip. The sample tokens are synthetic (`src/dev/samples.ts`).
- **Session**: Configuration status, session state with a truncated user id, Retry restore and Sign out when applicable.

From a shell, with the development client installed:

```sh
xcrun simctl openurl booted "edra-student://invite/student/devStudentInvite_0000000000000000000000000A"
adb shell am start -W -a android.intent.action.VIEW -d "edra-student://invite/booking/devBookingLink_00000000000000000000000000B0/join" com.mostafamones.edra.student
```

## Verification

Keep local ad hoc signing enabled when testing secure storage in the iOS Simulator. With `xcodebuild`, use the simulator SDK and `CODE_SIGN_IDENTITY=-`. Setting `CODE_SIGNING_ALLOWED=NO` can leave the app able to launch but unable to save an invitation in Keychain. No distribution identity is required.

In the development menu, select Student invite, relaunch, check that Pending invitation still displays the redacted student invite, then clear it. Confirm the empty state before changing accounts or testing another link.

`npm test` covers environment parsing, routes, deep link parsing, pending invitation persistence and expiry, intake ordering, session transitions and isolation, secure storage chunking, error classification, and the API client: refresh, retry key reuse, typed errors, cancellation, scope isolation, timeouts and path safety. Static checks do not cover native transitions, back gestures, Keychain/Keystore behavior, cold-launch and running link delivery or Supabase against a real project. Verify these on iOS and Android devices.
