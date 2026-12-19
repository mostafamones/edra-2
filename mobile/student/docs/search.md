# Global and Contextual Search

Edra Student provides server-authoritative Global Search from Home and contextual filtering inside the Lessons and Work tabs. Academic notes are intentionally excluded from search, filters, history, previews, and links.

## Global Search

- **Availability**: Shown only when the student has at least one connected academy. Empty Home (`Skip for now`), blocked accounts, and initial load failures hide search.
- **iOS**: Native floating tab bar adds a separate `SearchTab` beside Home, Lessons, and Work (`role: "search"` on iOS 26.1+ for the detached circular Liquid Glass search button; standard native tab fallback on earlier iOS versions). The screen presents a bottom floating search field with an optically centered magnifier, clear control, and circular close button that returns to the previous tab.
- **Android**: Connected Home exposes a top app bar search action. Opening it pushes Search onto `HomeStack` with a top app bar search pill, native back arrow, and Android hardware back support.
- **Scope & filters**: Filter by connected academy (`All academies` or one academy via the native `AcademiesSheet`) and by content type (`All`, `Lessons`, `Work`).
- **Matching & navigation**:
  - Unit title matches are deduplicated once per unit while individual matching lessons appear separately.
  - Matching nested sections open `UnitPage` with `focusSectionId`, expanding the ancestor path and scrolling directly to the matching section.
  - Pushing a Unit, Lesson, Assignment, or Exam keeps `SearchScreen` mounted underneath, preserving query, filters, academy selection, and scroll position on return.
- **Recents & Settings integration**:
  - Empty query shows removable **Recent searches**, server-authorized **Recent units**, and **Recently viewed** items.
  - Recording respects `Settings → Save recent searches` (`PreferencesStore`).
  - Individual entries can be removed in place; `Settings → Clear search history`, sign-out/account switch, and account deletion clear the account's `SearchHistoryStore`.
  - Recently viewed items are strictly filtered against the server's live `authorized` index and active connected academies so revoked, suspended, or disconnected items never appear.
- **States**: Loading skeletons, retryable network/API errors, partial academy unavailability warnings, and empty-result states with `Clear search` and `Broaden search` actions. Stale in-flight responses are cancelled via `LatestRequest`.

## Contextual Search

- **Lessons tab** (`LibraryScreen.tsx`): Filters loaded units and root lessons in place while preserving `Show all` and academy selection, with `Clear search` and `Show all` recovery actions.
- **Work tab** (`WorkScreen.tsx`): Filters loaded assignments and exams in place while preserving `To do` / `Submitted` and `All types` / `Assignment` / `Exam` filters, with `Clear search` and `Show all types` recovery actions.

## Development preview

Open **Developer → Global Search preview** (`DevSearchScenarios`) to exercise populated results, recents, empty results, suspended/locked access, and retryable failure scenarios without live backend dependencies.
