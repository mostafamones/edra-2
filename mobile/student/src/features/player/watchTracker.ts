import type { WatchedRange } from "../../api/studentPlayback.ts";

/**
 * Turns player time samples into the ranges of media actually played. The server unions ranges into unique
 * coverage, so this only has to avoid reporting what wasn't played: seeks, pauses, buffering and gaps that
 * can't be explained by continuous playback at the current speed never become ranges.
 *
 * A sample extends the open range only when the student was playing at both ends and the position moved
 * forward by no more than the elapsed wall time allows (`rate × elapsed × SLACK + TOLERANCE`). A larger
 * forward move or any backward move is a discontinuity (a seek); the next range starts at the new position.
 * Explicit seeks issued by the app call `seeked()` so even a small jump never counts.
 */

const SLACK = 1.25;
// Covers sample jitter and events delivered in a burst (0.5 s apart at up to 2×) after the JS thread resumes.
const TOLERANCE_SECONDS = 1.5;
const MERGE_EPSILON = 0.05;

export type Sample = Readonly<{ position: number; playing: boolean; rate: number; at: number }>;

export class WatchTracker {
  private last: Sample | null = null;
  private ranges: [number, number][] = [];

  /** A player time sample. `at` is wall time in milliseconds. */
  sample(position: number, playing: boolean, rate: number, at: number): void {
    if (!Number.isFinite(position) || position < 0) {
      this.last = null;
      return;
    }
    const previous = this.last;
    this.last = { position, playing, rate: rate > 0 && Number.isFinite(rate) ? rate : 1, at };
    if (!previous || !previous.playing || !playing) return;
    const advanced = position - previous.position;
    const elapsed = Math.max(0, at - previous.at) / 1000;
    // The slower of the two rates can't explain a jump the faster one could; use the larger, then slack.
    const allowed = Math.max(previous.rate, this.last.rate) * elapsed * SLACK + TOLERANCE_SECONDS;
    if (advanced > 0 && advanced <= allowed) this.add(previous.position, position);
  }

  /** The app moved the position (seek, ten-second jump, source swap): never bridge the jump. */
  seeked(): void {
    this.last = null;
  }

  /** Playback stopped or the surface went away; the next sample starts fresh. */
  interrupted(): void {
    this.last = null;
  }

  /** Whether any unreported range is waiting. */
  get hasPending(): boolean {
    return this.ranges.length > 0;
  }

  /**
   * Removes and returns up to `limit` ranges, clamped to `[0, duration]` and rounded to milliseconds. Ranges
   * that become empty after clamping are dropped. The rest stay for the next checkpoint.
   */
  take(duration: number | null, limit = 100): WatchedRange[] {
    const taken = this.ranges.splice(0, limit);
    const max = duration ?? Number.POSITIVE_INFINITY;
    return taken
      .map(([from, to]): [number, number] => [round(Math.min(Math.max(from, 0), max)), round(Math.min(to, max))])
      .filter(([from, to]) => to > from);
  }

  /** Returns ranges taken for a checkpoint that will never be sent (kept for the next one). */
  restore(ranges: readonly WatchedRange[]): void {
    for (const [from, to] of ranges) this.add(from, to);
  }

  /** Drops everything (account ended, video replaced). */
  clear(): void {
    this.ranges = [];
    this.last = null;
  }

  private add(from: number, to: number): void {
    const merged: [number, number][] = [];
    let next: [number, number] = [from, to];
    let placed = false;
    for (const range of this.ranges) {
      if (range[1] + MERGE_EPSILON < next[0]) merged.push(range);
      else if (next[1] + MERGE_EPSILON < range[0]) {
        if (!placed) {
          merged.push(next);
          placed = true;
        }
        merged.push(range);
      } else next = [Math.min(range[0], next[0]), Math.max(range[1], next[1])];
    }
    if (!placed) merged.push(next);
    this.ranges = merged;
  }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
