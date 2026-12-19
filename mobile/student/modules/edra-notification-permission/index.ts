import { requireOptionalNativeModule } from "expo";

export type NativeNotificationPermissionStatus = "granted" | "denied" | "restricted" | "undetermined" | "unavailable";

type NativeModule = {
  getStatusAsync(): Promise<NativeNotificationPermissionStatus>;
  requestAsync(): Promise<NativeNotificationPermissionStatus>;
};

/**
 * The local notification authorization module (iOS `UNUserNotificationCenter`; Android
 * `NotificationManager.areNotificationsEnabled()`, API 24+, used below API 33), or null in a
 * client built before it existed (rebuild the iOS or Android development client to pick it up).
 */
export const EdraNotificationPermission = requireOptionalNativeModule<NativeModule>("EdraNotificationPermission");
