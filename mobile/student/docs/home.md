# Home and the native app shell

After [joining](joining.md), a connected student lands on Home inside the native app shell. A student without an academy sees empty Home without tabs. Product rules: the owner-approved student specification (`mobile/docs/student/screens.md`, App shell and Home and ID, `states.md` First use and routine states, `integration.md`, with `home.png`, `android.png`, `empty.png`, `registered.png`, `suspended.png`, `loading.png` and `welcome.png`), not yet on this branch. Data comes only from the bearer academies contract (`GET /api/v1/student/academies` and `/academies/{academyId}`, see [joining](joining.md#academy-context)); everything else is a typed seam for later milestones, and a control whose seam is unbound is hidden.

## Shell

| Context | Shown |
| --- | --- |
| No academy (`EmptyHome`, `src/features/home/EmptyHome.tsx`) | **Edra** wordmark, the avatar, date, greeting, **Join your first academy** with Scan QR code and Paste invite link. No tab bar, ID, academy selector or search |
| Connected (`HomeHost`, `src/features/home/HomeScreen.tsx`) | Academy selector, ID shortcut (when bound), avatar, date, greeting, bell (when bound), the selected academy and, once a destination is bound, native tabs |
| Failed list or blocked account | The wordmark, avatar, greeting and the error with **Try again** or **Sign out**; no tab bar |

`StudentShell` (`src/features/home/StudentShell.tsx`) puts Home, Lessons and Work (Hugeicons `home-07`, `book-open-01` and `file-edit`, 24 pt at 4x via `navigation/barIcon.ts`) into native tabs through `createNativeTabsNavigator` (`src/navigation/`), a route adapter over react-native-screens `Tabs` (UITabBarController on iOS: the floating Liquid Glass tab bar on iOS 26 and the classic bar earlier; Material bottom navigation on Android, labelled, with the semantic surface and primary indicator colours). It mirrors the instructor companion's adapter without its search and action tabs. Home is always the first tab; **Lessons** and **Work** appear only when their destinations are bound (`HomeSeams.tabs`), and the tab bar appears only when at least one is. Production binds **Lessons** (the [Lessons library](lessons.md) with its [unit and lesson pages](unit-and-lesson.md), through `productionHomeSeams` in `src/features/home/productionSeams.tsx`) whenever the lessons service exists, so connected Home shows the tab bar with Home and Lessons; Work is still unbound. The shell mounts while Home is loading or ready; empty Home, failures and blocked accounts never mount it.

The shell lives inside the root stack's `Bootstrap` screen, so focused flows pushed on the root stack (scanner, account creation, recovery, and later readers, ID, player and full-screen assessments) cover the tab bar and return to the same tab. On iOS each tab's content gets its own safe-area provider (the controller's insets clear the tab bar); on Android a native inset view lifts the page above the bottom navigation. Search is not part of this milestone: no search button or field is shown.

## Header and greeting

- **Academy selector** (`school-01`, name, `arrow-down-01`) opens the **Academies** sheet: **All academies** (only with more than one academy), each academy with its access label (`Registered`, `Online access suspended`, `No open academic year`; nothing when active) and a tick on the current choice, then **Join another academy** with Scan QR code and Paste invite link. The sheet closes before the scanner or paste sheet opens (iOS waits for the page sheet to dismiss). With one academy the selector still opens the sheet for joining another.
- **ID shortcut** appears only when `HomeSeams.id` is bound (production binds it; see [Student ID](id.md)) and an academy in context has a current-year record. It opens `idTarget(selection, academies)`: the selected academy, or `null` in All academies for the first available ID. Nothing is remembered between openings.
- **Avatar** shows the preferred name's initials (up to two, Arabic included) or the account icon, and opens the **Account** sheet with **Sign out**. Profile replaces this sheet later.
- **Date** (`Tuesday, 15 December`, device locale) and the **greeting**: `Hi, <preferred name>` when the student summary provides one, else `Hi`. A name is never taken from an academy record or invented.
- **Bell** beside the greeting appears only when `HomeSeams.notifications` is bound; the unread dot shows only when the summary reports `hasUnread: true` (`Notifications, unread` for screen readers).

## Selected academy

`HomeModel` (`src/features/home/homeModel.ts`) owns the list and the selection (`HomeSelection`: one academy or All academies, `src/features/home/selection.ts`). It opens the academy just joined, else the last choice this session (memory only, including All academies when there is still more than one), else the first listed academy. A newer selection drops a late detail answer for the previous academy; nothing commits after the account scope ends.

| Access | Shown |
| --- | --- |
| `active` | Academy banner (year, name, school level), then the record's level, track and group rows until milestone 10's Today replaces them |
| `not_started` | **Registered** banner (name, year), level, track and group rows and **Classes haven’t started yet**. No learning sections |
| `suspended` | Banner, **Online access suspended** and `Contact <academy> to restore access.` (lock icon, text, never colour alone). Only My records stays (when bound) |
| `no_current_year` | Banner and **No open academic year** |

Beneath a selected academy, **Other academies** lists the rest (with access labels); a row switches to it. **All academies** shows the bound sections across academies and **Your academies** to open one. An intake outcome (an invalid or unkeepable link) appears under the greeting.

States: layout-matched skeletons (hero and four rows) while loading, `Couldn't load your academies.` with **Try again**, a disconnected academy (404) reloads the list, staff accounts and unverified numbers are blocked with **Sign out**. **Pull to refresh** (native `RefreshControl`, ready only) re-reads the list and the selected academy while the current view stays; the selection stays while it is still listed (else the first academy opens), an empty list shows empty Home, a failure shows an inline warning with **Try again**, and losing authority clears the academies and blocks. A deliberate selection supersedes a refresh in flight.

## Entrance

Only after the [welcome](joining.md#welcome) (never on launch, an already connected academy, reduced motion, switching, retrying or refreshing), Home's sections stage in through `Reveal` (70 ms apart, 320 ms fade and 12 pt rise, opacity and transform only) in `LANDING_STAGES` order (`src/features/academy/motion.ts`): header (selector, ID, avatar), greeting (date, greeting, bell, notices), hero (banner or Continue learning), daily (access state, record, Today), records (My records) and navigation (other academies). The native tab bar is not part of the stagger; it is present from the first frame.

## Seams for later milestones

`JoiningRoot` takes `home?: HomeSeams` (`src/features/home/seams.ts`) and passes it to Home. `RootScreen` binds `id` (the [student ID](id.md) route) and `tabs.lessons` (the [Lessons library](lessons.md) with its [unit and lesson pages](unit-and-lesson.md)) through `productionHomeSeams`; the other seams are unbound.

| Seam | Type | Consumer |
| --- | --- | --- |
| `summary` | `StudentSummarySource.read({ scope, signal }) → StudentSummary \| null` with `preferredName` and `hasUnread` | The upcoming web student summary API (preferred name, unread). Read once per Home mount and after each refresh by `StudentSummaryModel`; a failure keeps `Hi` and no dot |
| `notifications` | `{ open() }` | Notifications (bell) |
| `id` | `{ open(academyId \| null) }` | [Student ID](id.md); receives `idTarget` (`null` = All academies, first available ID) |
| `content` | `{ continueLearning?, today?, records? }`, each `(context: HomeContext) → ReactNode` | Milestone 10 Home sections. `allowedSections(detail)`: all for `active` and All academies, `records` alone for `suspended`, none for `not_started` and `no_current_year`. `continueLearning` replaces the banner |
| `tabs` | `{ lessons?, work? }`, each `(context: HomeContext) → ReactNode` | Lessons ([bound](lessons.md)) and Work roots (each owns its nested native stack) |

`HomeContext` carries the account `scope`, the `selection`, the connected `academies`, the selected academy's `detail` (`null` for All academies), `refreshCount` (incremented after each successful refresh, so sections reload with it) and `shell`, the shared header actions a tab needs to keep the academy selector and avatar (`select` changes the selection for every tab, `offersAll`, `preferredName`, `openScanner`, `openPaste`, `signOut`). Sections are called as functions: return an element (`<Today context={context} />`) rather than calling hooks directly, and own their loading, empty and error states. Detail routes opened from them carry the owning academy, never the All context.

## Development preview

**Joining preview** lists the Home scenarios over `PreviewAcademiesService` (`src/dev/previewJoin.ts`): one academy, two academies (selector with All academies), registered before teaching starts, a suspended academy beside another, an academy without an open year, a list that fails once, a pull to refresh that fails once, and **Shell seams**, which binds development placeholders for every seam (`src/dev/previewHome.tsx`): a preferred name with unread notifications, the bell and ID (alerts naming the target academy), dashed panels for the three sections, and Lessons and Work tabs showing the context they receive. Successful joining scenarios play the welcome and then stage Home in; **No academy: join options and skip** leads to empty Home. Nothing contacts a service. `npm run export:verify` fails if a scenario label, the preview name or the seam label ships, and requires the Home strings.

## Verification

`npm test` covers `HomeModel` (preferred, remembered and fallback selections, All academies only with several academies and without detail requests, late answers after switching, disconnected academies, blocked accounts, ended scopes, refresh keeping the view and selection, refresh failure, emptying and lost authority, a selection superseding a refresh), the selection helpers (labels, ID target, other academies, access labels), the greeting, initials and date, access-gated sections, tabs only for bound destinations, and the student summary (unbound, latest read wins, failures, ended scopes). Static checks do not cover the rendered shell on devices: native tabs on iOS 26 and earlier and Android, tab bar insets, the Academies and Account sheets and their hand-off to the scanner and paste sheet, pull to refresh, the entrance after the welcome, Dynamic Type, VoiceOver and TalkBack, reduced motion, narrow screens and both appearances. Verify these on iOS and Android devices.
