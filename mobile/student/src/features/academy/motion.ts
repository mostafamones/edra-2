/**
 * Timing for the post-join welcome and the staged reveal of the academy landing. Transform and opacity only,
 * so the layout never moves. Reduced motion uses a short static welcome and no reveal.
 *
 * Future seam (Phase 3 Home): the landing stages its sections in `LANDING_STAGES` order through `Reveal`.
 * Home adds its greeting, hero, daily rows, records and navigation to the same order; nothing else changes.
 */
export const LANDING_STAGES = ["header", "greeting", "hero", "daily", "records", "navigation"] as const;
export type LandingStage = (typeof LANDING_STAGES)[number];

export const WELCOME_MOTION = {
  /** Artwork scale and fade in. */
  artworkMs: 700,
  /** "Welcome to" and the academy name follow the artwork. */
  textDelayMs: 350,
  textMs: 450,
  /** Total time before the landing, animated. */
  holdMs: 2400,
  /** Total time before the landing with reduced motion (static). */
  reducedHoldMs: 1400,
  /** Delay between landing stages, and each stage's duration. */
  stageStepMs: 70,
  stageMs: 320,
  /** Starting offset of a staged section (points). */
  stageOffset: 12,
} as const;

export function welcomeHold(reducedMotion: boolean): number {
  return reducedMotion ? WELCOME_MOTION.reducedHoldMs : WELCOME_MOTION.holdMs;
}

/** When a landing stage starts, in milliseconds after the landing mounts. */
export function stageDelay(stage: LandingStage): number {
  return LANDING_STAGES.indexOf(stage) * WELCOME_MOTION.stageStepMs;
}
