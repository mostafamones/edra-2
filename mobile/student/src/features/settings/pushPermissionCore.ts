export type PushPermissionStatus = "granted" | "denied" | "restricted" | "undetermined" | "unavailable";

export interface PushPermissionAdapter {
  check(): Promise<PushPermissionStatus>;
  request(): Promise<PushPermissionStatus>;
  openSettings(): Promise<void>;
}

export const POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS" as const;

export type NativeNotificationModule = {
  getStatusAsync(): Promise<string>;
  requestAsync(): Promise<string>;
};

export type OptionalExpoNotifications = {
  getPermissionsAsync?: () => Promise<{ status?: string }>;
  requestPermissionsAsync?: () => Promise<{ status?: string }>;
};

export type AndroidPermissionsApi = {
  check(permission: typeof POST_NOTIFICATIONS): Promise<boolean>;
  request(permission: typeof POST_NOTIFICATIONS): Promise<string>;
  results: {
    GRANTED: string;
    DENIED: string;
    NEVER_ASK_AGAIN: string;
  };
};

export type PushPermissionDeps = {
  os: string;
  version: number | string;
  android?: AndroidPermissionsApi & {
    module?: NativeNotificationModule | null;
  };
  ios?: {
    module: NativeNotificationModule | null;
    expo?: OptionalExpoNotifications | null;
  };
  openSettings(): Promise<void>;
};

export function mapPermissionStatus(status: string | undefined): PushPermissionStatus {
  if (status === "granted" || status === "denied" || status === "restricted" || status === "undetermined") {
    return status;
  }
  return "unavailable";
}

function isAndroidPre13(version: number | string): boolean {
  const api = typeof version === "number" ? version : Number(version);
  return Number.isFinite(api) && api < 33;
}

/**
 * Creates the platform notification authorization adapter without bundling `expo-notifications`.
 * - iOS uses the local `EdraNotificationPermission` module (`UNUserNotificationCenter`) when present,
 *   falling back to `ExpoNotificationPermissionsModule` if bundled, or `unavailable` + `openSettings()`.
 * - Android 13+ (API 33+) uses `PermissionsAndroid.POST_NOTIFICATIONS` and avoids re-prompting after
 *   `NEVER_ASK_AGAIN` until a re-check confirms permission was granted in Settings.
 * - Android below API 33 uses `EdraNotificationPermission` (`NotificationManager.areNotificationsEnabled()`,
 *   API 24+) when present, or `unavailable` when missing/failing (never assumes `granted`).
 */
export function createPushPermissionAdapter(deps: PushPermissionDeps): PushPermissionAdapter {
  let androidBlocked = false;

  return {
    async check(): Promise<PushPermissionStatus> {
      if (deps.os === "android") {
        if (isAndroidPre13(deps.version)) {
          const native = deps.android?.module;
          if (!native) return "unavailable";
          try {
            return mapPermissionStatus(await native.getStatusAsync());
          } catch {
            return "unavailable";
          }
        }
        if (!deps.android) return "unavailable";
        try {
          const granted = await deps.android.check(POST_NOTIFICATIONS);
          if (granted) {
            androidBlocked = false;
            return "granted";
          }
          return "denied";
        } catch {
          return "unavailable";
        }
      }
      if (deps.os === "ios") {
        const native = deps.ios?.module;
        if (native) {
          try {
            return mapPermissionStatus(await native.getStatusAsync());
          } catch {
            return "unavailable";
          }
        }
        const expo = deps.ios?.expo;
        if (expo?.getPermissionsAsync) {
          try {
            const res = await expo.getPermissionsAsync();
            return mapPermissionStatus(res?.status);
          } catch {
            return "unavailable";
          }
        }
      }
      return "unavailable";
    },

    async request(): Promise<PushPermissionStatus> {
      if (deps.os === "android") {
        if (isAndroidPre13(deps.version)) {
          const native = deps.android?.module;
          if (native) {
            try {
              return mapPermissionStatus(await native.getStatusAsync());
            } catch {
              return "unavailable";
            }
          }
          await deps.openSettings().catch(() => {});
          return "unavailable";
        }
        if (!deps.android) return "unavailable";
        try {
          if (androidBlocked) {
            const granted = await deps.android.check(POST_NOTIFICATIONS);
            if (granted) {
              androidBlocked = false;
              return "granted";
            }
            return "denied";
          }
          const res = await deps.android.request(POST_NOTIFICATIONS);
          if (res === deps.android.results.GRANTED) {
            androidBlocked = false;
            return "granted";
          }
          if (res === deps.android.results.NEVER_ASK_AGAIN) {
            androidBlocked = true;
          }
          return "denied";
        } catch {
          return "unavailable";
        }
      }
      if (deps.os === "ios") {
        const native = deps.ios?.module;
        if (native) {
          try {
            return mapPermissionStatus(await native.requestAsync());
          } catch {
            return "unavailable";
          }
        }
        const expo = deps.ios?.expo;
        if (expo?.requestPermissionsAsync) {
          try {
            const res = await expo.requestPermissionsAsync();
            return mapPermissionStatus(res?.status);
          } catch {
            return "unavailable";
          }
        }
      }
      await deps.openSettings().catch(() => {});
      return this.check();
    },

    async openSettings(): Promise<void> {
      await deps.openSettings().catch(() => {});
    },
  };
}

/**
 * Coordinates asynchronous `check()` / `request()` calls with a monotonic generation counter so
 * stale responses or updates after unmount never overwrite newer permission state.
 */
export class PushPermissionTracker {
  private readonly adapter: PushPermissionAdapter;
  private readonly onChange: (status: PushPermissionStatus) => void;
  private generation = 0;
  private disposed = false;

  constructor(adapter: PushPermissionAdapter, onChange: (status: PushPermissionStatus) => void) {
    this.adapter = adapter;
    this.onChange = onChange;
  }

  async refresh(): Promise<PushPermissionStatus> {
    const gen = ++this.generation;
    const next = await this.adapter.check().catch(() => "unavailable" as const);
    if (!this.disposed && gen === this.generation) this.onChange(next);
    return next;
  }

  async request(): Promise<PushPermissionStatus> {
    const gen = ++this.generation;
    const next = await this.adapter.request().catch(() => "unavailable" as const);
    if (!this.disposed && gen === this.generation) this.onChange(next);
    return next;
  }

  handleAppState(state: string): void {
    if (state === "active") void this.refresh();
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
  }
}
