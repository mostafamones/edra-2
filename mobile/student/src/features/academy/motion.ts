/**
 * Timing for the post-join welcome and Home's staged entrance. Transform and opacity only, so the layout
 * never moves. Reduced motion uses a short static welcome and no reveal.
 *
 * Home stages its sections in `LANDING_STAGES` order through `Reveal`: header (selector, ID, avatar),
 * greeting (date, greeting, bell), hero (banner or Continue learning), daily (access state, record, Today),
 * records (My records) and navigation (other academies). The native tab bar is present from the first frame.
 */
export const LANDING_STAGES = ["header", "greeting", "hero", "daily", "records", "navigation"] as const;
export type LandingStage = (typeof LANDING_STAGES)[number];

export const WELCOME_MOTION = {
  /** Artwork scale and fade in. */
  artworkMs: 700,
  /** "Welcome to" and the academy name follow the artwork. */
  textDelayMs: 350,
  textMs: 450,
  /** Total time before Home, animated. */
  holdMs: 2400,
  /** Total time before Home with reduced motion (static). */
  reducedHoldMs: 1400,
  /** Delay between Home stages, and each stage's duration. */
  stageStepMs: 70,
  stageMs: 320,
  /** Starting offset of a staged section (points). */
  stageOffset: 12,
} as const;

export function welcomeHold(reducedMotion: boolean): number {
  return reducedMotion ? WELCOME_MOTION.reducedHoldMs : WELCOME_MOTION.holdMs;
}

/** When a Home stage starts, in milliseconds after it mounts. */
export function stageDelay(stage: LandingStage): number {
  return LANDING_STAGES.indexOf(stage) * WELCOME_MOTION.stageStepMs;
}
