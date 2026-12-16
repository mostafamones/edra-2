import { Model } from "../../core/model.ts";

/** Speeds offered by the player, in the order the speed control cycles through them. */
export const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/**
 * Account-level playback choices shared by the player and (later) Settings: auto-advance, on by default and
 * reversible, and the playback speed. Memory-only for now; Settings will own persistence. Create one per
 * signed-in account so another account never inherits them.
 */
export class PlaybackPreferences extends Model {
  private auto = true;
  private rate: PlaybackSpeed = 1;

  get autoAdvance(): boolean {
    return this.auto;
  }

  get speed(): PlaybackSpeed {
    return this.rate;
  }

  setAutoAdvance(value: boolean): void {
    if (value === this.auto) return;
    this.auto = value;
    this.changed();
  }

  setSpeed(value: PlaybackSpeed): void {
    if (value === this.rate || !PLAYBACK_SPEEDS.includes(value)) return;
    this.rate = value;
    this.changed();
  }

  /** The next speed in `PLAYBACK_SPEEDS`. */
  cycleSpeed(): PlaybackSpeed {
    const next = PLAYBACK_SPEEDS[(PLAYBACK_SPEEDS.indexOf(this.rate) + 1) % PLAYBACK_SPEEDS.length];
    this.setSpeed(next);
    return next;
  }
}

/** Formats a speed for the control, e.g. `1×`, `1.25×`. */
export function speedLabel(speed: number): string {
  return `${Number(speed.toFixed(2))}×`;
}

const byAccount = new WeakMap<object, PlaybackPreferences>();

/**
 * The preferences of one signed-in account (keyed by its `AccountScope`), so the player and Settings share
 * them and another account starts from the defaults.
 */
export function playbackPreferencesFor(scope: object): PlaybackPreferences {
  let preferences = byAccount.get(scope);
  if (!preferences) {
    preferences = new PlaybackPreferences();
    byAccount.set(scope, preferences);
  }
  return preferences;
}
