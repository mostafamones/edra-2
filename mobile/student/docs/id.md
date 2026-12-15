# Student ID

The student ID opens from the ID shortcut in [Home](home.md)'s header. It is a focused flow above the native shell, so the tab bar is hidden and back returns to Home. Product rules come from the owner-approved student specification: `mobile/docs/student/screens.md` (App shell, and Home and ID), `states.md` (academy suspension, refresh and session states) and `integration.md`, with `id.png`. That specification is not on this branch yet. Data comes only from the bearer IDs contract (`web/docs/api/student-home.md#student-id` and `student-home.openapi.yaml`, web commit `1f6b1773`). That is a source contract only, and its deployment is not verified here.

## Opening

- `HomeSeams.id.open(academyId)` receives `idTarget(selection, academies)` (`src/features/home/selection.ts`). For a selected academy it is that academy's id. For All academies it is `null`, which opens the first available ID. The shortcut is hidden when no academy in context has a current-year record (`no_current_year`). A suspended or not-started academy keeps its shortcut.
- `RootScreen` binds the seam whenever the IDs service exists, and it navigates to the root stack route `StudentId` with `{ academyId }`. The param is an identifier only. The IDs are read when the screen opens.
- `initialIndex(ids, academyId)` picks the requested academy's ID. If that academy has no ID (for example, its connection just ended), the first ID opens instead. The app never remembers the last ID shown: every opening starts from Home's current selection. A profile academy banner that opens its own ID belongs to the later profile milestone. It will use the same route with that academy's id.

## Screen

`StudentIdScreen.tsx` (`src/features/id/`) shows the native stack header **Student ID** with platform back.

| Part | Behavior |
| --- | --- |
| Tabs | One tab per ID, shown when there is more than one (`tablist` / `tab` with the selected state). Choosing a tab animates the pager to that ID. |
| Pager | A horizontal paging `ScrollView`, always laid out left to right. A swipe settles on the shown ID. Only the shown page is exposed to VoiceOver and TalkBack; the tabs switch academies for them. |
| Card header | Academy artwork (`banner_artwork`, recolored by `banner_color`, with the built-in fallback), the academy name and the year (`2026–27`). These are one header element, read as "Nile Physics, Academic year 2026 to 2027". |
| Person | Initials from the academy record name, the record name in its natural direction (`writingDirection: "auto"`, because Arabic names are common), and the school level **beneath the name only**. Track, group and participation never appear on the card. |
| Code | Shown only when the response has `student_code`: a black-on-white QR with its four-module quiet zone, the **Student code** label and the readable code, which screen readers spell out character by character. |
| No code | `student_code: null` shows the card without a QR or code. No code is invented, carried forward from an earlier response or reused. |
| Enlarge | Tapping the QR (**Enlarge QR code**) opens a full-screen white view with a QR sized to the shorter screen side, the academy name and the code. Close (or Android back) returns to the same ID. Switching academies or an ended account closes it. |
| Access | Below the card: **Online access suspended** (lock icon) or **Classes haven’t started yet** (calendar icon). Text and icon together, never color alone. The ID stays available during an online suspension. |
| Academy details | A row that opens a sheet with level, track, group and participation (**In person** or **Online only**). |

Under the [UI copy rules](../../../AGENTS.md#ui-copy-and-helper-text), the screen has no helper text.

## States

`StudentIdModel` (`src/features/id/idModel.ts`) owns one visit:

| Phase | Screen |
| --- | --- |
| `loading` | Skeleton of the tabs, banner, person and QR |
| `ready` | The pager on `index` |
| `empty` | **No student ID yet** (no academy with a current-year record), with Try again |
| `failed` | **Couldn't load your student ID.**, or the network or rate-limit message, with Try again |
| `blocked` | `403 STUDENT_ACCOUNT_REQUIRED`: the staff-account message with Sign out |

`unauthenticated` (a second 401 after the transport's single refresh) shows nothing new: the transport signs the session out, and the route closes. `cancelled` shows nothing.

## Account safety and privacy

- `StudentIdRoute` binds the screen to the account that was signed in when it opened. `shouldCloseId` (`routeGuard.ts`) closes the route when the IDs service is missing, when that account ended (sign-out, rejected session) or when another account is now signed in.
- When the account scope ends, the model clears the IDs before the screen leaves. A late answer for an ended account, a superseded request or a disposed model never commits.
- The IDs are online only. They stay in memory while the screen is open and are dropped on dispose. Codes and QR images are never persisted, cached across visits, logged or sent anywhere. The QR is generated on the device.

## Contract and decoding

`ApiStudentIdsService` (`src/api/studentIds.ts`, `AppServices.studentIds`) sends `GET api/v1/student/ids` over the scoped bearer `ApiClient`. The request has no query, body or identifier. `decodeStudentIds` is strict: the whole response is refused (`unavailable`) for any of the following:

- a missing key or a wrong type
- an academy id that is not a UUID, or a blank academy or record name
- a malformed `banner_color`
- an unknown `access`, or `no_current_year` (an academy in that state has no ID)
- an unknown participation type
- a non-integer year
- a code outside `^[A-Z0-9-]{1,20}$`
- a `qr_payload` that differs from `student_code`, or one present without the other
- a repeated academy

Failures map by status and stable code, never by message: `STUDENT_ACCOUNT_REQUIRED` becomes `student_required`, 429 or `THROTTLED` becomes `rate_limited`, and anything else is `unavailable` or `network`.

## QR compatibility

`qrMatrix` (`src/features/id/qr.ts`) encodes the bare code with `qrcode-generator` 2.0.4 (MIT, pure JavaScript, no native code), in alphanumeric mode with error correction M. That produces a version 1 or 2 symbol. It refuses anything the scanner would not accept. `QrCode.tsx` draws each row's dark runs as rectangles snapped to whole device pixels, forces left-to-right layout so the QR is never mirrored, and keeps black on white in both appearances.

The instructor companion reads the scanned text through `normalizeCode` (`mobile/react-native/src/features/sessions/scanner.ts`: trim, uppercase, `^[A-Z0-9-]{1,20}$`). Its server then checks the session roster and confirms attendance itself. The payload carries no credential, URL or personal data. A scan identifies the student and never authenticates or enrolls anyone.

## Development preview

**Student ID preview** in the developer hub lists `PREVIEW_ID` scenarios over `PreviewStudentIdsService` (`src/dev/previewId.ts`), using a preview account scope:

- two academies (opening on the second, a suspended one without a code)
- one academy with a code
- an Arabic record name with a 20-character code
- an academy registered before teaching starts
- empty (no current-year record)
- IDs that fail to load once
- a staff account
- an account that ends while the screen is open, which closes the screen

The joining preview's **Shell seams** scenario opens the same preview from Home's ID shortcut, on the selected preview academy or the first one in All academies. The codes are synthetic. Nothing contacts a service. `npm run export:verify` fails if a scenario label, a preview code or name, or the preview hub row ships. It also requires the production ID strings and the `api/v1/student/ids` path.

## Verification

`npm test` covers the following:

- **`studentIds.test.ts`**: the contract example decodes, the request uses the bearer alone, every malformed or inconsistent ID is refused, an undecodable response is never partial, failures map by code, a second 401 maps to `unauthenticated`, and an ended account sends nothing.
- **`idModel.test.ts`**: opening on the selected academy or the first available ID, switching, no remembered ID, empty and failed states with retry, blocked accounts, ignored unauthenticated and cancelled answers, clearing on account end, late answers, the route guard, and the card's year and Academy details copy.
- **`shell.test.ts`**: the ID shortcut target, including `no_current_year`.
- **`qr.test.ts`**: a scanner-compatibility roundtrip. The rendered runs are rasterised with the quiet zone at two scales and decoded by an independent decoder (`jsqr` 1.4.0, a development dependency that is not in the bundle). Each decode must return exactly the code, which the instructor normalization then accepts unchanged. The test also checks symbol size and run coverage, and that non-scanner payloads are refused.

The following have not been verified:

- scanning a phone screen with the instructor companion's camera on real devices, including screen brightness, glare and the enlarged view
- the rendered card, tabs and swipe, the sheet and the enlarged modal on iOS and Android
- Dynamic Type, VoiceOver and TalkBack, right-to-left layouts, narrow screens and both appearances
- the deployed `/api/v1/student/ids` endpoint

Verify these on devices against a deployment that has migration `20261227120000_student_home_identity.sql`.
