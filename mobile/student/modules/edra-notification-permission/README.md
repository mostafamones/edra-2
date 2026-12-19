# edra-notification-permission (iOS and Android)

Local Expo module for OS-level notification authorization status used by [Profile and Settings](../../docs/profile-and-settings.md#settings) without bundling `expo-notifications`. It adds no npm, CocoaPods, or Gradle dependency and does not register for remote push tokens or handle push delivery.

## Contract

`index.ts` exports `EdraNotificationPermission`, or `null` in a development client built before the module (or its platform target) existed. `src/features/settings/pushPermission.ts` is the only caller.

| Function | iOS | Android |
| --- | --- | --- |
| `getStatusAsync()` | Reads `UNUserNotificationCenter.current().notificationSettings().authorizationStatus` (`authorized`/`provisional`/`ephemeral` → `granted`, `denied` → `denied`, `notDetermined` → `undetermined`, unknown → `restricted`). | Reads `NotificationManager.areNotificationsEnabled()` (API 24+, matching `minSdk`): `true` → `granted`, `false` → `denied`, missing context/service or error → `unavailable`. |
| `requestAsync()` | Calls `requestAuthorization(options: [.alert, .badge, .sound])` only when `undetermined` (mapping `UNError.notificationsNotAllowed` to `restricted`); otherwise returns the current status. | Returns the current status from `getStatusAsync()` without prompting. Below API 33 Android has no runtime prompt; API 33+ prompts through `PermissionsAndroid.POST_NOTIFICATIONS`. |

## Usage in Settings

- **iOS**: delegates both `check()` and explicit `request()` here; falls back to `ExpoNotificationPermissionsModule` if bundled, or `unavailable` + `openSettings()`.
- **Android 13+ (API 33+)**: uses `PermissionsAndroid.POST_NOTIFICATIONS` (declared in `app.config.ts`), not this module.
- **Android `< 33` (API 24–32)**: calls `getStatusAsync()` on mount and foreground return (`AppState`), mapping blocked state to `denied` (`Open Settings` in `PushSettingsScreen`, `Paused` in `SettingsScreen`). When the module is absent or throws, reports `unavailable` (never assumes `granted`).

## Verification

Rebuild the development client after native changes (`npm run prebuild`, then `npm run ios` / `npm run android`, then `npm run native:save`). Android Kotlin compilation and on-device checks require an Android SDK/device: verify API 33+ prompts once for `POST_NOTIFICATIONS`, API 24–32 reflects toggling app notifications off/on in OS Settings upon returning to the foreground, and an older client without the module shows `unavailable` with `Open Settings`.
