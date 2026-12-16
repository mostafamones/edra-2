# Lessons library

The **Lessons** tab of the [native shell](home.md#shell) lists the student's units and lessons, grouped by academy, in Home's academy context. Product rules come from the owner-approved student specification: `mobile/docs/student/screens.md` (App shell, and Lessons and player), `states.md` (first use and routine states) and `integration.md`, with `lessons.png` and `unit.png`. That specification is not yet on this branch. Data comes only from the bearer lessons contract, `GET /api/v1/student/lessons` (`web/docs/api/student-lessons.md` and `student-lessons.openapi.yaml`, a source contract with no deployment claimed). The [unit and lesson pages](unit-and-lesson.md) open from the library; the [player](player.md), search and Home's Continue learning belong to later milestones.

## Tab and header

- `RootScreen` binds `HomeSeams.tabs.lessons` through `productionHomeSeams` (`src/features/home/productionSeams.tsx`) whenever the lessons service exists (public configuration). The tab bar therefore appears for every connected account with Home and **Lessons** (`book-open-01`). Work is still unbound.
- `LessonsTab` (`src/features/lessons/LessonsTab.tsx`) owns the tab's native stack (`LessonsStackParamList`): `Library` without a native header, plus `Unit` and `Lesson`, which production binds to the [unit and lesson pages](unit-and-lesson.md). Pages pushed inside the tab keep the tab bar; Back returns to the library with its scroll position.
- The header repeats Home's **academy selector** and **avatar** (`HomeHeader`, `AcademiesSheet` and `AccountSheet` from `HomeChrome.tsx`). The selection is shared: choosing an academy or All academies on Lessons changes it for Home as well, through `HomeContext.shell` (`select`, `offersAll`, `preferredName`, `openScanner`, `openPaste`, `signOut`). The ID shortcut and bell stay on Home, as in `lessons.png`.
- **Lessons** title with a native **Show all** switch. Off is My lessons (`show=mine`): held lessons, including expired unrevoked access. On is Show all (`show=all`): eligible publications and upcoming first publications too. The choice lasts for the tab's lifetime and is kept across academy changes.

## Library

`LessonsModel` (`src/features/lessons/lessonsModel.ts`) reads the selected academy (`academy_id`) or All academies (no `academy_id`) in the current scope. All academies shows one heading per academy, in the academy selector's order; a selected academy shows its entries without a heading.

| Entry | Row |
| --- | --- |
| Unit (`kind: unit`) | Artwork tile, title, progress line and bar: `3 of 8 lessons complete`, `Completed · 4 lessons`, and ` · 2 upcoming lessons` when Show all reveals some. No bar without a published lesson. Counts follow the scope, so the same unit can differ between My lessons and Show all. |
| Lesson at a program root (`kind: lesson`) | Artwork tile, title, a second line with the state's facts and the state label with an icon (never colour alone). |

| Lesson `state` | Label | Second line |
| --- | --- | --- |
| `completed` | Watched | — |
| `resume` | Resume | `1 of 3 complete` |
| `start` | Start | — |
| `locked` + `lesson_order` | Locked | `After <blocker>`, or `After an earlier lesson` when the blocker isn't visible |
| `locked` + `access` | Locked | — |
| `expired` | Expired | `Access ended 3 Dec` |
| `revoked` | Revoked | `Contact <academy>` |
| `upcoming` | Upcoming | `Opens Tue 22 Dec, 4:00 PM` |

Dates and times are in the academy's time zone (Africa/Cairo) in the device locale. Access takes precedence over progress: the app shows the server's `state`, so an expired or revoked lesson never reads Watched, and progress never unlocks anything.

Artwork is the contract's catalog id with an optional tint, drawn by `ArtworkBanner` (`tile`). An id the app doesn't bundle, or `null`, shows the built-in fallback (`abstract/eclipse`) in the tint or the default green.

## Academy states

| `status` | Shown in the academy's group |
| --- | --- |
| `ok` with entries | The rows. `truncated: true` adds `Showing the first 2,000 lessons.` |
| `ok` without entries | **No lessons yet** with a **Show all** action in My lessons; **No lessons published yet** in Show all |
| `unavailable` | The access state with icon and text: **Online access suspended** and `Contact <academy> to restore access.`, **Classes haven’t started yet**, **No open academic year**, or **Lessons aren't available right now.** when `access` is `active` (the database refused the read). Never an empty library or a failure |
| `failed` | **Couldn't load this academy's lessons.** with **Try again**, which re-reads only that academy (`academy_id`) and replaces its group; the other academies stay usable. An answer without the academy (or a `404`) removes it |

Entries of an `unavailable` or `failed` academy are never kept, even if a response carries some.

## States and safety

- **First request**: a layout-matched skeleton (a heading and four artwork rows). No placeholder data.
- **Context change** (selection or scope): the shown groups are dropped at once and the skeleton returns. The superseded request is cancelled, and any late answer for the previous academy or scope is discarded.
- **Pull to refresh** (native `RefreshControl`): keeps the view; a failure shows an inline warning with **Try again**. A Home refresh (`HomeContext.refreshCount`) also refreshes the library in place. A per-academy retry in flight is superseded by a refresh.
- **Initial failure**: **Couldn't load your lessons.** (or the network or rate-limit message) with **Try again**; no empty state.
- **Selected academy no longer connected** (`404`): the lessons are cleared and the not-connected message shows with **Try again**.
- **Staff account** (`403 STUDENT_ACCOUNT_REQUIRED`): the library is cleared and blocked with **Sign out**; nothing more is read.
- **Session**: the model is bound to the account scope of its Home mount. `401` refreshes once in the transport and then signs out; an ended account or a closed tab cancels requests and nothing commits afterwards. Nothing is stored on the device.

## Unit and lesson destinations

`LessonsTab` takes `pages?: LessonPagesBinding` (service and optional `LessonActions`) and `destinations?: LessonsDestinations` (`src/features/lessons/destinations.ts`). Production passes `pages`, which registers `LESSON_PAGES` ([unit and lesson pages](unit-and-lesson.md)):

| Seam | Props | Opened from |
| --- | --- | --- |
| `unit` | `LessonsDestinationProps<UnitTarget>`: `target` `{ academyId, unitId, show, title }`, `context`, `openLesson?`, `close` | A unit row (`Unit` route, pushed in the Lessons stack) |
| `lesson` | `LessonsDestinationProps<LessonTarget>`: `target` `{ academyId, lessonId, title }`, `context`, `openLesson`, `close` | A standalone lesson row (except `upcoming`, which has no page), the unit page, and the lesson page's blocker, prerequisites and Next lesson |

Targets carry identifiers and the header title only. A destination reads its own data and always names the owning academy, never All academies. `UnitTarget.show` keeps the library's scope, as the unit page requires. Without `pages` or `destinations` (unbound), rows have no chevron or press action, so nothing leads to a dead route.

Targets carry identifiers and the header title only; a destination reads its own data and always names the owning academy, never All academies. `UnitTarget.show` keeps the library's scope, as the unit page requires. While a seam is unbound (production today), rows have no chevron or press action, so nothing leads to a dead route. The decoded `LessonRow`, `UnitSummary`, counts and artwork types and decoders in `src/api/studentLessons.ts` are exported for the unit page. The lesson page's coupon and extension actions are the reusable [lesson access actions](lesson-access.md).

## Development preview

**Lessons preview** in the developer hub lists `PREVIEW_LESSONS` scenarios (`src/dev/samples.ts`) over `PreviewLessonsService` (`src/dev/previewLessons.ts`) and the joining preview's academies, inside the production Home shell with a preview account scope: two academies (units with bundled, unbundled and missing artwork, standalone lessons in every state; Show all adds an upcoming and an access-locked lesson), one academy, a failed academy that retries, a suspended academy beside another, nothing held yet (Show all reveals lessons), a library that fails once, a pull to refresh that fails once, and a staff account. Every scenario binds the production unit and lesson pages ([preview](unit-and-lesson.md#development-preview)). Open the **Lessons** tab after Home loads. Nothing contacts a service. `npm run export:verify` fails if a scenario label, preview title or the preview name ships, and requires the lessons path and library strings.

## Verification

`npm test` covers the client (request path and query, bearer-only reads, strict decoding with the contract's state invariants, scope and academy echo, duplicates, unknown kinds, dropped entries for unreadable academies, failure mapping by status and code, one refresh on 401, ended accounts), the presentation (progress lines, every lesson state and its second line in Africa/Cairo, openable rows, targets, group states) and `LessonsModel` (selection and scope changes, late answers, per-academy retry and removal, refresh keeping the view, Home refreshes, lost academies, initial failure, staff accounts, ended accounts and closed tabs). Static checks don't cover the rendered tab on devices: the nested native stack inside native tabs on iOS 26, earlier iOS and Android, the shared selector and sheets from the Lessons tab, the Show all switch, pull to refresh, artwork tiles, Dynamic Type, VoiceOver and TalkBack, narrow screens and both appearances. Verify these on iOS and Android devices, and against a deployed lessons API.
