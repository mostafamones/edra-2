# Profile and Settings

Implements Phase 7 for Edra Student: global identity and account management, read-only academy cards, and persistent settings.

## Entry and isolation

- Tapping the avatar on Home (including the no-academy empty Home) or the Lessons/Work header opens the focused `Profile` native stack route above the tab bar.
- `ProfileRoute` binds to the `AccountScope` that opened it and immediately closes on sign-out, account switch, rejected session, or account deletion.
- Preferences (`PreferencesStore`) and recent search history (`SearchHistoryStore`) are stored in `SecureStore` keyed per `userId`, reset immediately on `session.onAccountEnd`, and deleted via `clearFor(userId)` on account deletion.

## Profile and account flows

- **Profile** (`src/features/account/ProfileScreen.tsx`): displays circular avatar (or initials), preferred name, read-only school level, `My academies` banner cards (opening each academy's Student ID, or a read-only details sheet when no current-year ID exists), and `Account` rows (`Phone numbers`, `Settings`, `Security`, `Sign out` with confirmation).
  - The **Academic notes** row is only rendered when the `academicNotes` seam is supplied (hidden until the Notes phase is wired, with zero dead buttons).
- **Edit profile** (`EditProfileScreen.tsx` + `AvatarCropModal.tsx`): edits full name and optional display name (school level stays read-only). Photo selection supports camera, library, and removal, with a square-in-circle pan/zoom cropper (`crop.ts`) exporting a 512×512 square image with optimistic concurrency via opaque `avatar_version`.
- **Phone numbers** (`PhoneNumbersScreen.tsx`): reads verified phones and resumes unfinished session operations from `/api/v1/student/account/contacts` (`account-contact` Edge Function). Both current and new numbers are verified before committing; no password is asked. Refreshes the session token after a login-phone change.
- **Security** (`SecurityScreen.tsx`): verified password change (`/api/v1/student/account/password`, keeps current session and revokes others) and account deletion (`/api/v1/student/account/deletion`, requires typing `delete my account`, clears local preferences/search history and signs out).

## Settings

- **Settings** (`src/features/settings/SettingsScreen.tsx`):
  - **Appearance**: Light / Dark / System visual selector, persisted locally per account and synced to `ThemeProvider` in `App.tsx`.
  - **Time format**: 12-hour / 24-hour, synced to `profiles.time_format` and applied via `useHour12()` across all student clock displays (Home `Up next` and `Today`, Work list and assignment details, Attendance history and class details, Results detail timestamps, Exam overview/receipt/offline cutoff, Lessons schedule/access timestamps, and enrollment group schedules) while preserving the academy time zone (`Africa/Cairo`). Duration and countdown displays (`formatTime`, `duration`, `formatRemaining`) are unchanged.
  - **Lessons**: Auto-advance switch and playback speed picker (`0.75×`–`2×`), synced with `PlaybackPreferences` and persisted to `student_preferences`.
  - **Notifications** (`PushSettingsScreen.tsx`): checks OS permission on mount and foreground return (`AppState`), shows an explicit `Enable` opt-in prompt when `undetermined`, actionable guidance with `Open Settings` when `denied` or `unavailable`, a warning without a prompt when `restricted` (and summarizes both `denied` and `restricted` as `Paused` in Settings), and persists cross-academy push categories (`Classes & reminders`, `Assignments`, `Exams & results`, `Announcements & notes`) and class reminder timing (`Off`, `15 min`, `30 min`, `1 hour`).
  - **Search**: `Save recent searches` toggle and `Clear search history` confirmation backed by `SearchHistoryStore` (integration point for the upcoming Global Search phase).

## Known limitations

- `expo-notifications` is not currently bundled in `mobile/student/package.json`. On iOS, `PushPermissionAdapter` uses the local Expo module [edra-notification-permission](../modules/edra-notification-permission/README.md) (`EdraNotificationPermission`, backed by `UNUserNotificationCenter`) to read authorization status and run explicit opt-in prompts (mapping `UNError.notificationsNotAllowed` to `restricted`). Older iOS development clients built before this module existed must be rebuilt to pick it up; until rebuilt, the adapter falls back to `ExpoNotificationPermissionsModule` if present or reports `unavailable` with an `Open Settings` button. On Android 13+ (API 33+), `app.config.ts` declares `android.permission.POST_NOTIFICATIONS` and `PushPermissionAdapter` checks/requests it via `PermissionsAndroid`, stops re-prompting after `NEVER_ASK_AGAIN` until a re-check sees it granted, and reflects OS-level revocations on foreground return (note: `PermissionsAndroid.check` returns a single boolean without distinguishing never-asked from denied). On Android below API 33 (minSdk 24), `PushPermissionAdapter` reads app-level notification state through `EdraNotificationPermission` (`NotificationManager.areNotificationsEnabled()`), re-checks on foreground return, surfaces `denied` with `Open Settings` when blocked, and reports `unavailable` with `Open Settings` (without assuming `granted`) when an older Android development client lacks the module. Rebuild the Android development client (`npm run prebuild`, `npm run android`, `npm run native:save`) to pick up the manifest permission and native module. Remote push token registration and inbox delivery arrive in Phase 8.
- Cloud/disposable CI database migration checks (`npm run test:db`) run only on GitHub-hosted Actions runners (`scripts/db-test.sh`).
