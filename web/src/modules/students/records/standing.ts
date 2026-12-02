import { z } from "zod";
import type { PaletteKey } from "@/lib/palette";

export const STANDING_TIERS = ["A+", "A", "B", "C", "D", "F"] as const;
export type StandingTier = (typeof STANDING_TIERS)[number];

export const STANDING_TRENDS = ["up_fast", "up", "steady", "down", "down_fast"] as const;
export type StandingTrend = (typeof STANDING_TRENDS)[number];

export const MIN_STANDING_RESULTS = 4;

export type StudentStanding = {
  /** Letter tier once at least 4 non-excused results are published; null while still in progress. */
  tier: StandingTier | null;
  /** Tier before the latest announced result when at least 4 results exist. */
  previousTier: StandingTier | null;
  trend: StandingTrend;
  /** Overall average percentage (0..100, 1 decimal) across all announced results, or null while in progress. */
  score: number | null;
  /** Overall average percentage prior to the latest announced result, or null while in progress. */
  previousScore: number | null;
  /** Non-excused announced results counted for this annual record. */
  resultCount: number;
};

const TIER_RANK: Record<StandingTier, number> = {
  "A+": 6,
  A: 5,
  B: 4,
  C: 3,
  D: 2,
  F: 1,
};

export const STANDING_PALETTE: Record<StandingTier, PaletteKey> = {
  "A+": "green",
  A: "teal",
  B: "blue",
  C: "amber",
  D: "orange",
  F: "red",
};

const round1 = (value: number) => Math.round(value * 10) / 10;

const average = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Maps a percentage (0..100) to Edra's student standing tier. Matches `edra_private.standing_tier_info`. */
export function standingTier(score: number): StandingTier {
  if (score >= 95) return "A+";
  if (score >= 85) return "A";
  if (score >= 75) return "B";
  if (score >= 65) return "C";
  if (score >= 50) return "D";
  return "F";
}

/**
 * Computes a student's standing tier and trend from chronological announced percentages (oldest to newest).
 * Requires at least 4 results before assigning a tier; otherwise returns an in-progress standing.
 * Mirrors `edra_private.student_standing`.
 */
export function computeStudentStanding(percentagesChronological: readonly number[]): StudentStanding | null {
  if (percentagesChronological.length === 0) return null;
  if (percentagesChronological.length < MIN_STANDING_RESULTS) {
    return {
      tier: null,
      previousTier: null,
      trend: "steady",
      score: null,
      previousScore: null,
      resultCount: percentagesChronological.length,
    };
  }

  const score = round1(average(percentagesChronological));
  const previousScore = round1(average(percentagesChronological.slice(0, -1)));
  const tier = standingTier(score);
  const previousTier = standingTier(previousScore);

  const recentScore = round1(average(percentagesChronological.slice(-4)));
  const recentTier = standingTier(recentScore);

  const overallTierDelta = TIER_RANK[tier] - TIER_RANK[previousTier];
  const overallScoreDelta = round1(score - previousScore);
  const recentTierDelta = TIER_RANK[recentTier] - TIER_RANK[tier];
  const recentScoreDelta = round1(recentScore - score);

  const isFastUp = (td: number, sd: number) => td >= 2 || (td >= 1 && sd >= 12) || sd >= 15;
  const isUp = (td: number, sd: number) => td >= 1 || sd >= 5;
  const isFastDown = (td: number, sd: number) => td <= -2 || (td <= -1 && sd <= -12) || sd <= -15;
  const isDown = (td: number, sd: number) => td <= -1 || sd <= -5;

  let trend: StandingTrend = "steady";
  if (isFastUp(overallTierDelta, overallScoreDelta) || isFastUp(recentTierDelta, recentScoreDelta)) {
    trend = "up_fast";
  } else if (isFastDown(overallTierDelta, overallScoreDelta) || isFastDown(recentTierDelta, recentScoreDelta)) {
    trend = "down_fast";
  } else if (isUp(overallTierDelta, overallScoreDelta) || isUp(recentTierDelta, recentScoreDelta)) {
    trend = "up";
  } else if (isDown(overallTierDelta, overallScoreDelta) || isDown(recentTierDelta, recentScoreDelta)) {
    trend = "down";
  }

  return {
    tier,
    previousTier,
    trend,
    score,
    previousScore,
    resultCount: percentagesChronological.length,
  };
}

export const standingLabel = (tier: StandingTier) => `${tier} Student`;

/** Accessible description preserving both the current badge and where the student moved from. */
export function standingSummary(standing: StudentStanding): string {
  if (standing.tier === null) {
    return `Standing in progress, ${standing.resultCount} of ${MIN_STANDING_RESULTS} results`;
  }
  const base = standingLabel(standing.tier);
  const fromTier = standing.previousTier && standing.previousTier !== standing.tier
    ? ` from ${standingLabel(standing.previousTier)}`
    : "";
  switch (standing.trend) {
    case "up_fast": return `${base}, rising fast${fromTier}`;
    case "up": return `${base}, rising${fromTier}`;
    case "down_fast": return `${base}, falling fast${fromTier}`;
    case "down": return `${base}, falling${fromTier}`;
    case "steady": return base;
  }
}

/** Concise hover detail for the standing badge. */
export function standingTooltip(standing: StudentStanding): string {
  if (standing.tier === null || standing.score === null) {
    return `${standing.resultCount} of ${MIN_STANDING_RESULTS} results`;
  }
  const score = `${Math.round(standing.score)}% avg`;
  if (standing.trend === "steady") {
    return `${score} · ${standing.resultCount} results`;
  }
  const verb = {
    up_fast: "Up fast",
    up: "Up",
    down_fast: "Down fast",
    down: "Down",
  }[standing.trend];
  const prevScore = standing.previousScore !== null ? ` (${Math.round(standing.previousScore)}%)` : "";
  const origin = standing.previousTier && standing.previousTier !== standing.tier
    ? ` from ${standingLabel(standing.previousTier)}${prevScore}`
    : prevScore ? ` from${prevScore}` : "";
  return `${score} · ${verb}${origin}`;
}

export const rawStandingSchema = z.object({
  tier: z.enum(STANDING_TIERS).nullable(),
  previous_tier: z.enum(STANDING_TIERS).nullable(),
  trend: z.enum(STANDING_TRENDS),
  score: z.number().nullable(),
  previous_score: z.number().nullable(),
  result_count: z.number().int().positive(),
});

export const toStudentStanding = (raw: z.infer<typeof rawStandingSchema>): StudentStanding => ({
  tier: raw.tier,
  previousTier: raw.previous_tier,
  trend: raw.trend,
  score: raw.score,
  previousScore: raw.previous_score,
  resultCount: raw.result_count,
});
