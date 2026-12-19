# Notifications and Announcements

Focused student notifications inbox and announcement-only detail sheet.

**Scope:** Notifications and published announcements only. Academic notes remain deferred as WIP and are excluded from inbox projections, filters (`All` / `Unread` / `Announcements`), unread counts, mark-all-read writes, and deep links.

## Features

- **Home unread indicator**: Home's greeting bell shows an unread dot only when the authoritative unread total (announcements + student notifications) is positive, updating immediately when items are read or marked all read.
- **Inbox (`NotificationsScreen`)**:
  - Focused native screen (tab bar hidden) mounted inside `RecordsStack` so returning from a linked class or destination preserves the active filter, scroll position, and open announcement sheet.
  - Segmented filter bar: **All**, **Unread** (with positive count badge), and **Announcements**.
  - Optional academy selector sheet when connected to multiple academies.
  - Chronological Cairo-timezone date groups (**Today**, **Yesterday**, or formatted date), full-width hairlines, pull-to-refresh, load-more pagination, loading skeletons, inline errors with retry, and filter-aware empty states.
  - Safe previews: published result notifications never expose scores or marks.
- **Announcement detail (`AnnouncementSheet` + `ReactionControls`)**:
  - Native `Sheet` with academy `ArtworkBanner`, level/group context, author initials and name, Cairo timestamp respecting the 12h/24h preference, plain-text body paragraphs, and any permitted linked class row.
  - All six reaction states: no reactions (`+ React`), existing positive chips + `+`, compact floating picker above controls (`👍 ❤️ 👏 🔥 🙏 🎉` in exact order, no keyboard/custom emoji), tinted selected chip with outline & checkmark, replace, and remove.
  - Privacy: never displays reactor names/identities or long-press lists; API decoder rejects unexpected identity fields.
  - Race-safe and retry-safe writes (`AnnouncementDetailModel`): monotonic sequence numbers drop out-of-order replies; unknown outcomes reconcile against the server before retrying; withdrawal or lost authority clears content and controls immediately and removes the item from the inbox.
- **Authenticated deep links & native push lifecycle (`expo-notifications`)**:
  - `edra-student://notifications`, `https://<trustedHost>/learn/notifications`, and `edra-student://announcements/<academyId>/<announcementId>` queue in memory (`LinkIntake.pendingDestination`), revalidate authority on open, and clear on sign-out/account change.
  - `expo-notifications` (`58.1.12`, pinned for Expo SDK 58) is configured in `app.config.ts` with `enableRemoteNotifications: true`, `enableBackgroundRemoteNotifications: false`, and Android default channel `edra-student-default`.
  - `PushDeviceManager` registers/rotates native APNs/FCM device tokens (`getDevicePushTokenAsync` + live `addPushTokenListener`) only when OS permission is granted and at least one Phase 7 push category is enabled, unregisters when permission is revoked or all categories are turned off, and unregisters before explicit sign-out (`SessionController.onBeforeSignOut`).
  - `PushListenerCoordinator` configures foreground banner presentation (`setNotificationHandler`), ensures the Android notification channel, refreshes in-app state on foreground receipt (`addNotificationReceivedListener`), and routes cold-start (`getLastNotificationResponse`) and warm (`addNotificationResponseReceivedListener`) taps through `LinkIntake` with response deduplication and `clearLastNotificationResponse()`.

## Deployment-only credential & configuration gaps

- **iOS APNs**: Signing team, Push Notifications capability provisioning profile, and Apple `.p8` APNs key are deployment-only and intentionally excluded from the repository.
- **Android FCM**: `google-services.json` and Firebase Cloud Messaging (FCMv1) service account credentials are deployment-only and excluded from the repository.
- **Server push transport**: `web/src/modules/notifications/student-dispatch.server.ts` remains cleanly idle until APNs/FCM credentials are configured in Cloudflare Worker secrets; no real push traffic is sent in local development or CI.
- **Build inputs**: Android builds register FCM tokens only when prebuilt with `EDRA_STUDENT_GOOGLE_SERVICES_FILE`. Notifications use the brand notification icon and colour. See [release prerequisites](release.md) for the complete APNs, FCM and signing steps.
- **Development client rebuild**: Rebuild iOS/Android development clients (`npm run prebuild`, `npm run ios` / `npm run android`, `npm run native:save`) to pick up the newly bundled `expo-notifications` native modules and entitlements.

## Development previews

Open **Developer -> Notifications & Announcements preview** (`DevNotificationsScenarios`) to inspect:
- Connected two-academy inbox (`All` / `Unread` / `Announcements`)
- Announcement with selected reaction & linked class
- Six curated reactions picker open
- Session-free announcement with no reactions (`+ React`)
- Withdrawn announcement deep link
- Reaction failure with retry
- Empty inbox & retryable initial load failure
