import { requireOptionalNativeModule } from "expo";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, PermissionsAndroid, Platform } from "react-native";

import { EdraNotificationPermission } from "../../../modules/edra-notification-permission/index.ts";
import {
  PushPermissionTracker,
  createPushPermissionAdapter,
  type OptionalExpoNotifications,
  type PushPermissionAdapter,
  type PushPermissionStatus,
} from "./pushPermissionCore.ts";

export type { PushPermissionAdapter, PushPermissionStatus };

/**
 * Checks OS notification permission without requiring `expo-notifications` to be bundled.
 * - iOS uses the local `EdraNotificationPermission` (`UNUserNotificationCenter`) module when
 *   present, falling back to `ExpoNotificationPermissionsModule` if bundled, or `unavailable` +
 *   `openSettings()`.
 * - Android 13+ uses `PermissionsAndroid.POST_NOTIFICATIONS`.
 * - Android below API 33 uses `EdraNotificationPermission` (`NotificationManager.areNotificationsEnabled()`),
 *   returning `unavailable` if the native module is absent in an older client.
 */
export function nativePushPermission(): PushPermissionAdapter {
  return createPushPermissionAdapter({
    os: Platform.OS,
    version: Platform.Version,
    android: {
      check: (permission) => PermissionsAndroid.check(permission),
      request: (permission) => PermissionsAndroid.request(permission),
      results: PermissionsAndroid.RESULTS,
      module: EdraNotificationPermission,
    },
    ios: {
      module: EdraNotificationPermission,
      expo: requireOptionalNativeModule<OptionalExpoNotifications>("ExpoNotificationPermissionsModule"),
    },
    openSettings: () => Linking.openSettings(),
  });
}

/** Tracks OS notification permission on mount and whenever the app returns to the foreground. */
export function usePushPermission(adapter: PushPermissionAdapter) {
  const [status, setStatus] = useState<PushPermissionStatus>("undetermined");
  const trackerRef = useRef<PushPermissionTracker | null>(null);

  useEffect(() => {
    const tracker = new PushPermissionTracker(adapter, setStatus);
    trackerRef.current = tracker;
    void tracker.refresh();
    const sub = AppState.addEventListener("change", (state) => {
      tracker.handleAppState(state);
    });
    return () => {
      tracker.dispose();
      if (trackerRef.current === tracker) trackerRef.current = null;
      sub.remove();
    };
  }, [adapter]);

  const refresh = useCallback(async () => {
    if (trackerRef.current) return trackerRef.current.refresh();
    const next = await adapter.check().catch(() => "unavailable" as const);
    setStatus(next);
    return next;
  }, [adapter]);

  const request = useCallback(async () => {
    if (trackerRef.current) return trackerRef.current.request();
    const next = await adapter.request().catch(() => "unavailable" as const);
    setStatus(next);
    return next;
  }, [adapter]);

  const openSettings = useCallback(() => {
    void adapter.openSettings();
  }, [adapter]);

  return { status, refresh, request, openSettings };
}
