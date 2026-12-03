import { describe, expect, it } from "vitest";

import {
  computeStudentStanding, rawStandingSchema, standingLabel, standingSummary, standingTier, standingTooltip, toStudentStanding,
} from "./standing";

describe("student standing", () => {
  it("maps percentages to the expected letter tiers", () => {
    expect(standingTier(100)).toBe("A+");
    expect(standingTier(95)).toBe("A+");
    expect(standingTier(94.9)).toBe("A");
    expect(standingTier(85)).toBe("A");
    expect(standingTier(84.9)).toBe("B");
    expect(standingTier(75)).toBe("B");
    expect(standingTier(74.9)).toBe("C");
    expect(standingTier(65)).toBe("C");
    expect(standingTier(64.9)).toBe("D");
    expect(standingTier(50)).toBe("D");
    expect(standingTier(49.9)).toBe("F");
    expect(standingTier(0)).toBe("F");
  });

  it("returns null when there are no announced results and in-progress for fewer than 4 results", () => {
    expect(computeStudentStanding([])).toBeNull();
    expect(computeStudentStanding([100])).toEqual({
      tier: null,
      previousTier: null,
      trend: "steady",
      score: null,
      previousScore: null,
      resultCount: 1,
    });
    expect(computeStudentStanding([100, 96, 98])).toEqual({
      tier: null,
      previousTier: null,
      trend: "steady",
      score: null,
      previousScore: null,
      resultCount: 3,
    });
    expect(standingSummary(computeStudentStanding([100])!)).toBe("Standing in progress, 1 of 4 results");
    expect(standingTooltip(computeStudentStanding([100, 95])!)).toBe("2 of 4 results");
  });

  it("uses overall average for tier so an 81% avg with recent 91/100/100 is an up-and-coming B, not A+", () => {
    // 7 results averaging 81.0%: [55, 65, 75, 81, 91, 100, 100] -> overall 81.0% (B), recent 4 avg 93.0% (A)
    const standing = computeStudentStanding([55, 65, 75, 81, 91, 100, 100]);
    expect(standing).toMatchObject({
      tier: "B",
      previousTier: "B",
      trend: "up_fast",
      score: 81,
      resultCount: 7,
    });
    expect(standingSummary(standing!)).toBe("B Student, rising fast");
  });

  it("distinguishes rising, surging, falling, and falling fast once 4 results exist", () => {
    const rising = computeStudentStanding([70, 70, 70, 90]);
    // overall avg: 75.0 (B), previous avg: 70.0 (C)
    expect(rising).toMatchObject({ tier: "B", previousTier: "C", trend: "up", score: 75, previousScore: 70 });
    expect(standingSummary(rising!)).toBe("B Student, rising from C Student");

    const surging = computeStudentStanding([50, 50, 50, 100]);
    // overall avg: 62.5 (D), previous avg: 50.0 (D), delta +12.5
    expect(surging).toMatchObject({ tier: "D", previousTier: "D", trend: "up", score: 62.5, previousScore: 50 });

    const surgingTier = computeStudentStanding([50, 60, 60, 100, 100]);
    // overall avg: 74.0 (C), previous avg: 67.5 (C), recent 4: [60, 60, 100, 100] = 80.0 (B), +6.0; or [40, 40, 80, 90, 100] -> overall 70 (C), recent 4 = 77.5 (B)
    expect(surgingTier?.trend).toBe("up");

    const falling = computeStudentStanding([90, 90, 90, 66]);
    // overall avg: 84.0 (B), previous avg: 90.0 (A)
    expect(falling).toMatchObject({ tier: "B", previousTier: "A", trend: "down", score: 84, previousScore: 90 });
    expect(standingSummary(falling!)).toBe("B Student, falling from A Student");

    const droppingFast = computeStudentStanding([96, 96, 96, 40]);
    // overall avg: 82.0 (B), previous avg: 96.0 (A+), delta -14.0
    expect(droppingFast).toMatchObject({ tier: "B", previousTier: "A+", trend: "down_fast", score: 82, previousScore: 96 });
    expect(standingSummary(droppingFast!)).toBe("B Student, falling fast from A+ Student");
  });

  it("stays steady for minor fluctuations within the same tier", () => {
    const standing = computeStudentStanding([88, 90, 89, 91, 90]);
    expect(standing?.tier).toBe("A");
    expect(standing?.trend).toBe("steady");
    expect(standingLabel(standing!.tier!)).toBe("A Student");
    expect(standingTooltip(standing!)).toBe("90% avg · 5 results");
  });

  it("parses database standing JSON payloads including in-progress records", () => {
    const parsed = rawStandingSchema.parse({
      tier: "F",
      previous_tier: "D",
      trend: "down",
      score: 45.5,
      previous_score: 54,
      result_count: 5,
    });
    expect(toStudentStanding(parsed)).toEqual({
      tier: "F",
      previousTier: "D",
      trend: "down",
      score: 45.5,
      previousScore: 54,
      resultCount: 5,
    });

    const inProgress = rawStandingSchema.parse({
      tier: null,
      previous_tier: null,
      trend: "steady",
      score: null,
      previous_score: null,
      result_count: 2,
    });
    expect(toStudentStanding(inProgress)).toEqual({
      tier: null,
      previousTier: null,
      trend: "steady",
      score: null,
      previousScore: null,
      resultCount: 2,
    });
  });
});
