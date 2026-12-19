import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { PushPlatform, PushProvider } from "../../api/notifications.ts";
import type {
  NativeNotificationEventsAdapter,
  NativePushToken,
  NativePushTokenAdapter,
  NotificationTapEvent,
} from "./pushCore.ts";

export {
  PushDeviceManager,
  PushListenerCoordinator,
  anyPushCategoryEnabled,
  extractNotificationDeepLink,
  type NativeNotificationEventsAdapter,
  type NativePushToken,
  type NativePushTokenAdapter,
  type NotificationDeepLinkReceiver,
  type NotificationTapEvent,
  type PushCategoryPreferences,
} from "./pushCore.ts";

export const ANDROID_DEFAULT_NOTIFICATION_CHANNEL = "edra-student-default";

function toNativePushToken(raw: Notifications.DevicePushToken | null | undefined): NativePushToken | null {
  const token = typeof raw?.data === "string" ? raw.data.trim() : "";
  if (token.length < 16) return null;
  const platform: PushPlatform = Platform.OS === "ios" ? "ios" : "android";
  const provider: PushProvider = platform === "ios" ? "apns" : "fcm";
  return { platform, provider, token };
}

function toTapEvent(response: Notifications.NotificationResponse | null | undefined): NotificationTapEvent | null {
  if (!response?.notification?.request) return null;
  return {
    id: response.notification.request.identifier ?? null,
    data: response.notification.request.content?.data ?? null,
  };
}

/**
 * Native device push token adapter backed by `expo-notifications`.
 * Returns `null` cleanly when running on a simulator/emulator or a client built without
 * push credentials/FCM configuration.
 */
export function nativePushTokenAdapter(): NativePushTokenAdapter {
  return {
    async getDeviceToken(): Promise<NativePushToken | null> {
      try {
        const result = await Notifications.getDevicePushTokenAsync();
        return toNativePushToken(result);
      } catch {
        return null;
      }
    },
    onTokenRefresh(listener: (token: NativePushToken) => void): () => void {
      try {
        const sub = Notifications.addPushTokenListener((deviceToken) => {
          const parsed = toNativePushToken(deviceToken);
          if (parsed) listener(parsed);
        });
        return () => sub.remove();
      } catch {
        return () => {};
      }
    },
  };
}

/**
 * Native foreground, cold-start, and tap notification lifecycle adapter backed by
 * `expo-notifications`.
 */
export function nativeNotificationEventsAdapter(): NativeNotificationEventsAdapter {
  return {
    configureForegroundPresentation(): void {
      try {
        Notifications.setNotificationHandler({
          handleNotification: async () => ({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: true,
            shouldSetBadge: false,
          }),
        });
      } catch {
        // Native module absent in an older development client.
      }
    },
    async ensureDefaultChannel(): Promise<void> {
      if (Platform.OS !== "android") return;
      try {
        await Notifications.setNotificationChannelAsync(ANDROID_DEFAULT_NOTIFICATION_CHANNEL, {
          name: "Edra Student",
          importance: Notifications.AndroidImportance.DEFAULT,
        });
      } catch {
        // Ignore on older clients or non-Android environments.
      }
    },
    getLastNotificationResponse(): NotificationTapEvent | null {
      try {
        return toTapEvent(Notifications.getLastNotificationResponse());
      } catch {
        return null;
      }
    },
    clearLastNotificationResponse(): void {
      try {
        Notifications.clearLastNotificationResponse();
      } catch {
        // Ignore if unavailable.
      }
    },
    onForegroundReceived(listener: (data: unknown) => void): () => void {
      try {
        const sub = Notifications.addNotificationReceivedListener((notification) => {
          listener(notification.request.content?.data ?? null);
        });
        return () => sub.remove();
      } catch {
        return () => {};
      }
    },
    onNotificationTap(listener: (event: NotificationTapEvent) => void): () => void {
      try {
        const sub = Notifications.addNotificationResponseReceivedListener((response) => {
          const event = toTapEvent(response);
          if (event) listener(event);
        });
        return () => sub.remove();
      } catch {
        return () => {};
      }
    },
  };
}
