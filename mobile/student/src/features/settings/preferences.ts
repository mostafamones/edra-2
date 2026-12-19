import type {
  AccountPlaybackSpeed,
  ReminderMinutes,
  ServerPreferences,
  ServerPreferencesPatch,
  TimeFormat,
} from "../../api/account.ts";
import type { SecureItems } from "../../auth/secureStorage.ts";
import { Model } from "../../core/model.ts";
import type { AccountScope } from "../../core/scope.ts";
import type { ThemePreference } from "../../design/tokens/colors.ts";
import { playbackPreferencesFor, type PlaybackSpeed } from "../player/preferences.ts";
import type { PushPermissionStatus } from "./pushPermission.ts";

/**
 * Account-isolated settings for Edra Student.
 * - `appearance` (`light` | `dark` | `system`) is stored locally per account on this device.
 * - All other fields mirror the server contract (`/api/v1/student/account/preferences`) and are also
 *   cached locally per account so cold launches render immediately without flickering.
 * - Switching accounts or signing out resets in-memory state immediately before loading the next account.
 */
export type AccountPreferences = Readonly<
  ServerPreferences & {
    appearance: ThemePreference;
  }
>;

export const DEFAULT_PREFERENCES: AccountPreferences = Object.freeze({
  appearance: "system",
  timeFormat: "24h",
  autoAdvance: true,
  playbackSpeed: 1,
  pushClasses: true,
  pushAssignments: true,
  pushExams: true,
  pushAnnouncements: true,
  classReminderMinutes: 30,
  saveRecentSearches: true,
});

const KEY_PREFIX = "edra.student.prefs.v1.";

function storageKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

const SPEEDS = new Set<number>([0.75, 1, 1.25, 1.5, 1.75, 2]);
const REMINDERS = new Set<number>([0, 15, 30, 60]);

function parseStored(raw: string | null): AccountPreferences {
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const appearance: ThemePreference =
      parsed.appearance === "light" || parsed.appearance === "dark" ? parsed.appearance : "system";
    const timeFormat: TimeFormat = parsed.timeFormat === "12h" ? "12h" : "24h";
    const speed = typeof parsed.playbackSpeed === "number" && SPEEDS.has(parsed.playbackSpeed)
      ? (parsed.playbackSpeed as AccountPlaybackSpeed)
      : 1;
    const reminder = typeof parsed.classReminderMinutes === "number" && REMINDERS.has(parsed.classReminderMinutes)
      ? (parsed.classReminderMinutes as ReminderMinutes)
      : 30;
    return {
      appearance,
      timeFormat,
      autoAdvance: typeof parsed.autoAdvance === "boolean" ? parsed.autoAdvance : true,
      playbackSpeed: speed,
      pushClasses: typeof parsed.pushClasses === "boolean" ? parsed.pushClasses : true,
      pushAssignments: typeof parsed.pushAssignments === "boolean" ? parsed.pushAssignments : true,
      pushExams: typeof parsed.pushExams === "boolean" ? parsed.pushExams : true,
      pushAnnouncements: typeof parsed.pushAnnouncements === "boolean" ? parsed.pushAnnouncements : true,
      classReminderMinutes: reminder,
      saveRecentSearches: typeof parsed.saveRecentSearches === "boolean" ? parsed.saveRecentSearches : true,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export class PreferencesStore extends Model {
  private readonly storage: SecureItems;
  private current: AccountPreferences = DEFAULT_PREFERENCES;
  private activeScope: AccountScope | null = null;
  private unsubscribePlayback: (() => void) | null = null;
  private syncingPlayback = false;
  private serverSynced = false;
  private appearanceTouched = false;
  private generation = 0;

  constructor(storage: SecureItems, initial: AccountPreferences = DEFAULT_PREFERENCES) {
    super();
    this.storage = storage;
    this.current = initial;
  }

  get value(): AccountPreferences {
    return this.current;
  }

  get ownerId(): string | null {
    return this.activeScope?.userId ?? null;
  }

  /** Resets in-memory state to defaults (called when the account ends). */
  reset(): void {
    this.generation += 1;
    this.unsubscribePlayback?.();
    this.unsubscribePlayback = null;
    this.activeScope = null;
    this.serverSynced = false;
    this.appearanceTouched = false;
    this.current = DEFAULT_PREFERENCES;
    this.changed();
  }

  /** Loads the account's cached preferences and binds bidirectional sync with `PlaybackPreferences`. */
  async loadFor(scope: AccountScope): Promise<void> {
    if (!scope.isActive) return;
    if (this.activeScope === scope) return;
    this.generation += 1;
    const gen = this.generation;
    this.unsubscribePlayback?.();
    this.unsubscribePlayback = null;
    this.activeScope = scope;
    this.serverSynced = false;
    this.appearanceTouched = false;
    this.current = DEFAULT_PREFERENCES;
    this.changed();

    const raw = await this.storage.getItemAsync(storageKey(scope.userId)).catch(() => null);
    if (gen !== this.generation || !scope.isActive || this.activeScope !== scope) return;
    const stored = parseStored(raw);
    if (this.serverSynced) {
      // Authoritative server preferences or a local patch already arrived while storage was loading;
      // keep them and only restore the locally cached appearance if the user has not changed it.
      if (!this.appearanceTouched && stored.appearance !== this.current.appearance) {
        this.current = { ...this.current, appearance: stored.appearance };
        void this.persist(scope.userId, this.current);
      }
    } else {
      this.current = this.appearanceTouched
        ? { ...stored, appearance: this.current.appearance }
        : stored;
    }
    this.bindPlayback(scope);
    this.changed();
  }

  /** Applies authoritative server preferences for the currently active scope, keeping local `appearance`. */
  applyServer(scope: AccountScope, server: ServerPreferences): void {
    if (!scope.isActive || this.activeScope !== scope) return;
    this.serverSynced = true;
    this.current = { ...server, appearance: this.current.appearance };
    this.pushToPlayback(scope);
    this.changed();
    void this.persist(scope.userId, this.current);
  }

  /** Updates local `appearance` (never sent to server). */
  setAppearance(appearance: ThemePreference): void {
    this.appearanceTouched = true;
    if (this.current.appearance === appearance) return;
    this.current = { ...this.current, appearance };
    this.changed();
    if (this.activeScope?.isActive) {
      void this.persist(this.activeScope.userId, this.current);
    }
  }

  /** Optimistically applies a server-backed preference patch locally (caller persists to API & calls `applyServer` or rolls back). */
  applyLocalPatch(scope: AccountScope, patch: ServerPreferencesPatch): AccountPreferences {
    const previous = this.current;
    if (!scope.isActive || this.activeScope !== scope) return previous;
    this.serverSynced = true;
    this.current = { ...this.current, ...patch };
    this.pushToPlayback(scope);
    this.changed();
    void this.persist(scope.userId, this.current);
    return previous;
  }

  /** Deletes persisted preferences for a deleted account. */
  async clearFor(userId: string): Promise<void> {
    if (this.activeScope?.userId === userId) this.reset();
    await this.storage.deleteItemAsync(storageKey(userId)).catch(() => {});
  }

  private bindPlayback(scope: AccountScope): void {
    const playback = playbackPreferencesFor(scope);
    this.pushToPlayback(scope);
    this.unsubscribePlayback = playback.subscribe(() => {
      if (this.syncingPlayback || this.activeScope !== scope || !scope.isActive) return;
      const speed = playback.speed as AccountPlaybackSpeed;
      if (playback.autoAdvance === this.current.autoAdvance && speed === this.current.playbackSpeed) return;
      this.current = { ...this.current, autoAdvance: playback.autoAdvance, playbackSpeed: speed };
      this.changed();
      void this.persist(scope.userId, this.current);
    });
  }

  private pushToPlayback(scope: AccountScope): void {
    const playback = playbackPreferencesFor(scope);
    this.syncingPlayback = true;
    try {
      playback.setAutoAdvance(this.current.autoAdvance);
      playback.setSpeed(this.current.playbackSpeed as PlaybackSpeed);
    } finally {
      this.syncingPlayback = false;
    }
  }

  private async persist(userId: string, prefs: AccountPreferences): Promise<void> {
    await this.storage.setItemAsync(storageKey(userId), JSON.stringify(prefs)).catch(() => {});
  }
}

export function timeFormatLabel(format: TimeFormat): string {
  return format === "12h" ? "12-hour" : "24-hour";
}

export function reminderLabel(minutes: ReminderMinutes): string {
  switch (minutes) {
    case 0:
      return "Off";
    case 15:
      return "15 minutes before";
    case 30:
      return "30 minutes before";
    case 60:
      return "1 hour before";
  }
}

export function pushSummaryLabel(prefs: ServerPreferences, osStatus: PushPermissionStatus): string {
  if (osStatus === "denied" || osStatus === "restricted") return "Paused";
  const enabled = [prefs.pushClasses, prefs.pushAssignments, prefs.pushExams, prefs.pushAnnouncements].filter(Boolean).length;
  if (enabled === 4) return "All";
  if (enabled === 0) return "Off";
  return "Custom";
}

export function memorySecureItems(): SecureItems {
  const map = new Map<string, string>();
  return {
    getItemAsync: async (key) => map.get(key) ?? null,
    setItemAsync: async (key, value) => {
      map.set(key, value);
    },
    deleteItemAsync: async (key) => {
      map.delete(key);
    },
  };
}
