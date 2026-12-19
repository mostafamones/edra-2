import type { NotificationsService, PushPlatform, PushProvider } from "../../api/notifications.ts";
import type { SecureItems } from "../../auth/secureStorage.ts";
import { AccountScope } from "../../core/scope.ts";
import type { PushPermissionStatus } from "../settings/pushPermissionCore.ts";

export type PushCategoryPreferences = Readonly<{
  pushClasses: boolean;
  pushAssignments: boolean;
  pushExams: boolean;
  pushAnnouncements: boolean;
}>;

export type NativePushToken = Readonly<{
  platform: PushPlatform;
  provider: PushProvider;
  token: string;
}>;

/**
 * Narrow native push token adapter. When no native push token module is bundled (e.g., before
 * APNs/FCM credentials are configured), `getDeviceToken()` returns `null` and registration stays idle.
 */
export interface NativePushTokenAdapter {
  getDeviceToken(): Promise<NativePushToken | null>;
  onTokenRefresh?(listener: (token: NativePushToken) => void): () => void;
}

const DEVICE_ID_KEY = "edra.student.pushDeviceId.v1";

/** Whether at least one Phase 7 push category preference is enabled. */
export function anyPushCategoryEnabled(prefs: PushCategoryPreferences): boolean {
  return prefs.pushClasses || prefs.pushAssignments || prefs.pushExams || prefs.pushAnnouncements;
}

/**
 * Manages the device push token lifecycle for the signed-in student:
 * - Registers or rotates the device token when OS permission is granted and at least one category is enabled.
 * - Unregisters when OS permission is revoked or all categories are turned off.
 * - Unregisters on explicit sign-out before credentials are cleared (bounded timeout) and resets local state
 *   on account end so a previous account's async result can never register for the next account.
 */
export class PushDeviceManager {
  private readonly service: NotificationsService | null;
  private readonly store: SecureItems;
  private readonly adapter: NativePushTokenAdapter;
  private readonly newId: () => string;
  private deviceIdPromise: Promise<string> | null = null;
  private registered: { userId: string; token: string; deviceId: string } | null = null;
  private generation = 0;

  constructor(options: {
    service: NotificationsService | null;
    store: SecureItems;
    adapter: NativePushTokenAdapter;
    newId: () => string;
  }) {
    this.service = options.service;
    this.store = options.store;
    this.adapter = options.adapter;
    this.newId = options.newId;
  }

  private async deviceId(): Promise<string> {
    this.deviceIdPromise ??= (async () => {
      try {
        const existing = await this.store.getItemAsync(DEVICE_ID_KEY);
        if (existing && existing.length >= 8 && existing.length <= 128) return existing;
      } catch {}
      const fresh = this.newId();
      try {
        await this.store.setItemAsync(DEVICE_ID_KEY, fresh);
      } catch {}
      return fresh;
    })();
    return this.deviceIdPromise;
  }

  async sync(
    scope: AccountScope,
    permission: PushPermissionStatus,
    prefs: PushCategoryPreferences,
  ): Promise<void> {
    if (!this.service || !scope.isActive) return;
    const run = ++this.generation;
    const shouldRegister = permission === "granted" && anyPushCategoryEnabled(prefs);

    if (!shouldRegister) {
      if (this.registered && this.registered.userId === scope.userId) {
        const { deviceId } = this.registered;
        this.registered = null;
        await this.service.unregisterPushDevice({ scope, deviceId }).catch(() => {});
      }
      return;
    }

    const tokenInfo = await this.adapter.getDeviceToken().catch(() => null);
    if (!tokenInfo || !scope.isActive || run !== this.generation) return;

    const deviceId = await this.deviceId();
    if (!scope.isActive || run !== this.generation) return;

    if (
      this.registered &&
      this.registered.userId === scope.userId &&
      this.registered.token === tokenInfo.token &&
      this.registered.deviceId === deviceId
    ) {
      return;
    }

    const result = await this.service.registerPushDevice({
      scope,
      platform: tokenInfo.platform,
      provider: tokenInfo.provider,
      token: tokenInfo.token,
      deviceId,
    });
    if (!scope.isActive || run !== this.generation) return;
    if (result.ok) {
      this.registered = { userId: scope.userId, token: tokenInfo.token, deviceId };
    }
  }

  /**
   * Handles a live OS push-token rotation event without re-calling `getDeviceToken()` (which
   * would re-trigger the listener). Ignores events when permission or categories are off or when
   * the account scope has ended.
   */
  async registerRotatedToken(
    scope: AccountScope,
    permission: PushPermissionStatus,
    prefs: PushCategoryPreferences,
    tokenInfo: NativePushToken,
  ): Promise<void> {
    if (!this.service || !scope.isActive) return;
    if (permission !== "granted" || !anyPushCategoryEnabled(prefs)) return;
    const run = ++this.generation;
    const deviceId = await this.deviceId();
    if (!scope.isActive || run !== this.generation) return;
    if (
      this.registered &&
      this.registered.userId === scope.userId &&
      this.registered.token === tokenInfo.token &&
      this.registered.deviceId === deviceId
    ) {
      return;
    }
    const result = await this.service.registerPushDevice({
      scope,
      platform: tokenInfo.platform,
      provider: tokenInfo.provider,
      token: tokenInfo.token,
      deviceId,
    });
    if (!scope.isActive || run !== this.generation) return;
    if (result.ok) {
      this.registered = { userId: scope.userId, token: tokenInfo.token, deviceId };
    }
  }

  /** Subscribes to live push token refresh events for the active scope, returning an unsubscribe function. */
  listenForTokenRefresh(
    scope: AccountScope,
    permission: PushPermissionStatus,
    prefs: PushCategoryPreferences,
  ): () => void {
    if (!this.service || !scope.isActive || !this.adapter.onTokenRefresh) return () => {};
    if (permission !== "granted" || !anyPushCategoryEnabled(prefs)) return () => {};
    return this.adapter.onTokenRefresh((tokenInfo) => {
      void this.registerRotatedToken(scope, permission, prefs, tokenInfo);
    });
  }

  async unregisterBeforeSignOut(endedScope: AccountScope, timeoutMs = 2500): Promise<void> {
    this.generation += 1;
    const current = this.registered;
    this.registered = null;
    if (!this.service || !current || current.userId !== endedScope.userId) return;

    const cleanupScope = new AccountScope(endedScope.userId);
    const timer = setTimeout(() => cleanupScope.end(), timeoutMs);
    try {
      await this.service.unregisterPushDevice({ scope: cleanupScope, deviceId: current.deviceId });
    } catch {
      // Best-effort: sign-out must never block if offline.
    } finally {
      clearTimeout(timer);
      cleanupScope.end();
    }
  }

  reset(): void {
    this.generation += 1;
    this.registered = null;
  }
}

export type NotificationTapEvent = Readonly<{
  /** Unique identifier of the notification response for cold-start/live deduplication. */
  id: string | null;
  /** Raw `data` payload from the native notification request content. */
  data: unknown;
}>;

export interface NativeNotificationEventsAdapter {
  configureForegroundPresentation(): void;
  ensureDefaultChannel(): Promise<void>;
  getLastNotificationResponse(): NotificationTapEvent | null;
  clearLastNotificationResponse(): void;
  onForegroundReceived(listener: (data: unknown) => void): () => void;
  onNotificationTap(listener: (event: NotificationTapEvent) => void): () => void;
}

export interface NotificationDeepLinkReceiver {
  receive(url: string): Promise<void>;
}

/**
 * Extracts a candidate deep link string from a push notification payload (`deepLink` or `url`).
 * Validation and authority enforcement stay in `LinkIntake` / `parseDeepLink` (which rejects
 * unknown schemes, untrusted hosts, malformed UUIDs, and academic notes).
 */
export function extractNotificationDeepLink(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const candidate = typeof record.deepLink === "string"
    ? record.deepLink
    : typeof record.url === "string"
      ? record.url
      : null;
  if (!candidate) return null;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Coordinates native notification lifecycle events:
 * - Configures foreground presentation and the Android default channel.
 * - Refreshes in-app state when a push arrives in the foreground.
 * - Consumes cold-start and live notification taps and routes validated deep links into `LinkIntake`,
 *   deduplicating identical response IDs and clearing the last response once handled.
 */
export class PushListenerCoordinator {
  private readonly events: NativeNotificationEventsAdapter;
  private readonly links: NotificationDeepLinkReceiver;
  private readonly onForegroundNotification?: () => void;
  private stopForeground: (() => void) | null = null;
  private stopTap: (() => void) | null = null;
  private handledColdId: string | null = null;
  private started = false;

  constructor(options: {
    events: NativeNotificationEventsAdapter;
    links: NotificationDeepLinkReceiver;
    onForegroundNotification?: () => void;
  }) {
    this.events = options.events;
    this.links = options.links;
    this.onForegroundNotification = options.onForegroundNotification;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.events.configureForegroundPresentation();
    void this.events.ensureDefaultChannel().catch(() => {});

    this.stopForeground = this.events.onForegroundReceived(() => {
      this.onForegroundNotification?.();
    });

    this.stopTap = this.events.onNotificationTap((event) => {
      if (event.id && event.id === this.handledColdId) {
        this.handledColdId = null;
        return;
      }
      this.handleTap(event);
    });

    const initial = this.events.getLastNotificationResponse();
    if (initial) {
      this.handledColdId = initial.id;
      this.handleTap(initial);
    }
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.stopForeground?.();
    this.stopForeground = null;
    this.stopTap?.();
    this.stopTap = null;
  }

  private handleTap(event: NotificationTapEvent): void {
    const url = extractNotificationDeepLink(event.data);
    this.events.clearLastNotificationResponse();
    if (url) {
      void this.links.receive(url);
    }
  }
}
