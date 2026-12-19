# Unit and lesson pages

The unit page and the lesson page open inside the **Lessons** tab's native stack, above the [Lessons library](lessons.md). Product rules come from the owner-approved student specification: `mobile/docs/student/screens.md` (App shell, and Lessons and player), `states.md` (first use and routine states, academy suspension, expired explanation, never granted or revoked) and `integration.md`, with `unit.png`, `player.png` and `expired.png`. That specification is not yet on this branch. Data comes only from the bearer lessons contract (`web/docs/api/student-lessons.md` and `student-lessons.openapi.yaml`, a source contract with no deployment claimed):

- `GET /api/v1/student/academies/{academyId}/units/{unitId}[?show=all]`
- `GET /api/v1/student/academies/{academyId}/lessons/{lessonId}`

Home and Lessons open the same lesson page. The production app provides [playback](player.md), private documents and [access actions](lesson-access.md). [Work](work.md) opens assignment detail or an [exam overview](exams.md) above the current tab. Search remains separate.

## Binding

- `productionHomeSeams` (`src/features/home/productionSeams.tsx`) passes `pages: { service: lessons, actions: lessonActions }` to `LessonsTab`. `lessons` is the bearer `ApiLessonsService` (`StudentLessonsService`: the library plus `LessonDetailsService`). `RootScreen` passes the scoped services in `lessonActions`.
- With `pages`, `LessonsTab` registers `LESSON_PAGES` (`UnitPage` from `UnitScreen.tsx` and `LessonPage` from `LessonScreen.tsx`) as M12's `LessonsDestinations`, and provides their service, actions and per-account unit memory through `LessonPagesProvider` (`pagesContext.tsx`). The destination components are stable module-level types, so re-rendering Home doesn't remount a page. An explicit `destinations` prop still overrides them.
- Unit rows in the library now push `Unit` (`UnitTarget`: academy, unit, the library's `show` and the title). Standalone lessons push `Lesson`, except `upcoming` ones. The unit page pushes lessons, and the lesson page pushes its blocker, prerequisite lessons and Next lesson. Every page keeps the tab bar and the native title and Back.
- A page always reads its target's owning academy and ignores Home's selection. If Home's connected list stops including the academy, the page clears and shows the not-connected message with **Back**. If the academy's access in Home stops being `active`, the page clears and shows the academy state, and reads again once access returns. A Home refresh (`refreshCount`) refreshes an open page in place.

## Unit page

- **Banner**: the unit's artwork (built-in fallback for `null` or an unbundled id) with the academy name, the unit title and the scope's progress line. The shared academy selector and avatar sit above the Lessons back link.
- **Tree**: sections and lessons in authored order as a single flattened list (`unitRows` in `unitPage.ts`), with full-width hairlines. Nested rows are indented, and lessons inside a section have a guide line.
  - A section row has a chevron (rotated when open), its title and `completed / total` (none without a published lesson). It is a button with the expanded state, and its screen-reader label carries the progress wording.
  - A lesson row shows a leading mark: a check for Watched, a calendar for Upcoming, otherwise its number among the unit's published lessons (`01`, `02`, …). Numbers are counted over the whole unit, so they don't change with expansion. Then the title, the state's second line and the state label as text, as in the library (`lessonStatus`). A chevron appears only when the row opens (`canOpenLesson`, so never on upcoming rows). The Continue lesson is tinted and its number uses the primary colour.
- **Expansion and scroll**: the first visit opens the server's `expand` plus the path to `continue_lesson_id`, then scrolls the Continue lesson about a third down the viewport. Afterwards the student's own expansion and scroll position are kept per academy, unit and scope in `UnitMemory`. They survive pull to refresh and are restored when the unit is opened again during the same Lessons tab session. Back from a lesson returns to the still-mounted page in place. The memory lives in memory only, belongs to one account and is dropped for an academy whose learning becomes unavailable or that leaves.
- `truncated: true` adds `Some lessons in this unit may not be shown.`

## Lesson page

- **Heading**: academy name, lesson title and the ancestor sections (`place.path`, the unit first). The lesson detail carries no artwork, so the heading uses the page background.
- **Status** (`lessonAccess` in `lessonPage.ts`): icon and text, never colour alone. Access takes precedence over progress.

| `state` | Title | Facts |
| --- | --- | --- |
| `completed` | Watched | `Access until <date, time>` when it expires; `n of m activities complete` |
| `resume` | In progress | As above |
| `start` | Not started | As above |
| `locked` + `lesson_order` | Locked | `Watch <blocker> first` (or `Watch an earlier lesson first`), and an **Open <blocker>** button when the blocker is visible |
| `locked` + `access` | Locked | Unmet prerequisites below |
| `expired` | Lesson access expired | The expiry date and time |
| `revoked` | Access revoked | `Contact <academy>` |

  Dates and times are in the academy's time zone (Africa/Cairo). Expired and revoked lessons never show progress as complete.
- **Description** when not blank.
- **Actions** include Start, Resume and Watch again. Students can redeem an eligible coupon on access-locked, expired and revoked lessons. The annual 48-hour extension applies only to expired lessons. Both actions require satisfied prerequisites.
- **Complete first** lists missing prerequisites. A prerequisite can open its owning lesson. Eligible prerequisite assessments open Work in the owning academy.
- **Activities**: the ordered `items` (teaching order; a document follows its video), with an icon tile, the title and the kind and facts: `Watched · 5:32`, `Paused · 12:44` (saved position), `Video · 7:08`, `Document`, `Assignment`, `Exam`, `Answers · Assignment`. Explanations and documents require active access. Only explanations check required lesson order. Assessments can remain available after expiry and earned answers have independent authorization. A closed item shows **Locked** with a lock icon. A row has a chevron and opens only when its seam is bound. `No activities in this lesson yet` without items.
- **Next lesson**: `place.next` as a final row that pushes that lesson. The contract has no previous lesson, so the page relies on native Back.

## Production flows

`LessonMedia` presents the player in a full-screen native modal above either tab. The current account owns the player, preferences and progress. Adjacent explanation videos may advance automatically. Documents and eligible answers require an explicit tap. A locked item or assessment stops progression. Completion and refusal refresh the lesson. Closing media or changing access also refreshes Home, the library and open units in place, preserving expanded sections.

`PrivateDocument` requests a fresh link for each open. It closes the viewer when the app backgrounds, the account ends or the link expires. The iOS reader uses an ephemeral WebView with scripts and external navigation disabled. Android uses the [native reader](../modules/edra-document/README.md) for PDFs and supported images up to 25 MB. No link is passed to a third-party viewer.

An academy-wide refusal triggers a fresh academy read, unmounting both protected stacks. A missing lesson clears just that detail because another published lesson may still be available.

## Optional action callbacks

`LessonActions` (`src/features/lessons/actions.ts`), passed as `productionHomeSeams({ lessonActions })` or `LessonsTab pages.actions`:

| Seam | Request | Shown as |
| --- | --- | --- |
| `play` | `PlayRequest`: `itemId`, `itemTitle`, `positionSeconds` (saved resume position) | The primary play button and video rows |
| `openDocument` | `DocumentRequest`: `itemId`, `itemTitle` | Document rows |
| `openAssessment` | `AssessmentRequest`: `assessmentId`, `assessmentKind`, `title`, `answers` (answer material) | Assessment, answer and prerequisite rows. An explicit callback takes precedence; otherwise Work opens the assignment or exam overview, not an exam attempt or answer video. |
| `redeemCoupon` | `CouponRequest`: `couponType` | **Redeem coupon** |
| `extendAccess` | `ExtensionRequest`: `expiredAt` | **Extend by 48 hours** |

Every request also carries `academyId`, `academyName`, `lessonId`, `lessonTitle` and `reload()`. `reload()` re-reads the lesson page in place after the flow is acknowledged, and does nothing once the page has closed or the account has ended. Requests carry identifiers and titles only, never playback ids, document links or tokens. Each flow authorizes again with the server. The extension flow must show the resulting end time before commitment, and replaying it must not spend a second extension (server rule).

## States and safety

`UnitModel` and `LessonModel` (`pageModels.ts`) share one page lifecycle:

- **First read**: a layout-matched skeleton (banner and rows). No placeholder data.
- **Pull to refresh** (native `RefreshControl`) and **Home refresh**: keep the page, its expansion and scroll position. A failure shows an inline warning with **Try again**.
- **Initial failure**: `Couldn't load this unit.` / `Couldn't load this lesson.` (or the network or rate-limit message) with **Try again**. Never an empty page.
- **404** (`not_found`: not visible in this scope, not a unit, or not connected): the page is cleared and shows `This unit isn't available.` / `This lesson isn't available.` with **Back**.
- **403 `LEARNING_UNAVAILABLE`**: the page is cleared and shows the academy state from `details.reason` (`Online access suspended` with `Contact <academy> to restore access.`, `Classes haven’t started yet`, `No open academic year`, or `Lessons aren't available right now.`) with **Back**. The ID and official records keep their own surfaces.
- **Staff account** (`403 STUDENT_ACCOUNT_REQUIRED`): cleared and blocked with **Sign out**.
- **Late answers**: each page owns one `LatestRequest`. A newer read, a closed page, an ended account or a context clear cancels the read in flight, and nothing it returns commits. `401` refreshes once in the transport and then signs out. Nothing is stored on the device.
- **Decoding** (`decodeUnitPage`, `decodeLessonPage`): strict. The echoed scope, academy, unit and lesson must match the request. Tree nodes and items must be unique. Lesson detail is never `upcoming`, and lock reasons and blockers follow the row invariants. Assessment fields appear only on related work, and durations are non-negative. Any mismatch rejects the whole response (shown as unavailable).

## Development preview

**Lessons preview** binds the production unit and lesson pages in every scenario over `PreviewLessonsService` (`src/dev/previewLessons.ts`). The first physics unit has nested sections (a completed section, the Continue lesson with an order-locked successor, a nested section with a start and an access-locked lesson, an expired lesson and, in Show all, an upcoming one that `expand` opens). Its other units are flat. Every published lesson has detail with three videos, a document, an assignment and its answers, a Next lesson and, depending on its state, prerequisites, a coupon type or the extension. **Lesson action seams (later milestones)** also binds `LessonActions` that show each typed request in an alert. **Unit and lesson page failures** fails a unit's first read and a lesson's refresh, answers 404 for access-locked lessons and `LEARNING_UNAVAILABLE` (suspended) for revoked ones. **Staff account** blocks the pages too. Lesson and access data are synthetic. Opening media loads public samples. The Formula sheet opens a W3C image under **One academy** and a W3C sample PDF in other media scenarios. Both use the private lesson viewer. `npm run export:verify` fails if a scenario label or preview title ships, and requires the unit and lesson paths and page strings.

## Verification

`npm test` covers:

- **Client**: paths and the scope query, bearer-only reads, strict decoding and echo checks, 404 and `LEARNING_UNAVAILABLE` reasons, malformed ids never sent, ended accounts.
- **Presentation**: tree order, expansion, numbering, section counts, paths, unit memory isolation, every lesson state on the page, item gating by the lesson state, subtitles, unbound actions, prerequisites, coupon and extension eligibility, the primary play choice.
- **Models**: first-visit expansion and the Continue restore, kept expansion across refreshes and visits, refresh failures, clearing on 404, 403 and staff accounts, superseded, closed and ended-account answers, lost and restricted academies from Home's context, Home refreshes, lesson reloads.
- **Preview data**.

Static checks don't cover the rendered pages on devices: the nested stack inside native tabs on iOS 26, earlier iOS and Android, banner layout, scroll restoration and the Continue scroll, expansion, pull to refresh, Dynamic Type, VoiceOver and TalkBack (expanded state, row labels), narrow screens and both appearances. Verify these on iOS and Android devices, and against a deployed lessons API.
