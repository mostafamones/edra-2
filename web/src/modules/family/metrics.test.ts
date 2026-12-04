import { describe, expect, it } from "vitest";

import { latestRecap, percent, resultSummary, score } from "./metrics";
import type { ReportActivity, ReportResult } from "./types";

const result = (id: string, type: ReportResult["type"], total: number, max: number, day: number, corrected = false): ReportResult => ({
  type, id, title: id, score: total, maxScore: max, percent: (total / max) * 100,
  announcedAt: `2026-11-${String(day).padStart(2, "0")}T10:00:00Z`, updatedAt: `2026-11-${String(day + 1).padStart(2, "0")}T10:00:00Z`,
  corrected, previousScore: corrected ? 1 : null,
});

describe("resultSummary", () => {
  it("averages percentages with equal weight and keeps types apart", () => {
    const summary = resultSummary([result("a", "exam", 5, 10, 1), result("b", "exam", 18, 20, 2), result("c", "assignment", 0, 4, 3)], "exam");
    expect(summary.count).toBe(2);
    expect(summary.average).toBe(70);
    expect(resultSummary([result("c", "assignment", 0, 4, 3)], "assignment").average).toBe(0);
  });

  it("has no average or change for empty and single series", () => {
    expect(resultSummary([], "exam")).toMatchObject({ count: 0, average: null, latest: null, change: null });
    expect(resultSummary([result("a", "exam", 5, 10, 1)], "exam")).toMatchObject({ change: null, latest: { id: "a" } });
  });

  it("orders the trend by first announcement, so a correction stays in place", () => {
    const summary = resultSummary([result("late", "exam", 9, 10, 9), result("early", "exam", 4, 10, 2, true)], "exam");
    expect(summary.trend.map(item => item.id)).toEqual(["early", "late"]);
    expect(summary.change).toBe(50);
  });

  it("keeps only the most recent eight results in the trend but averages all", () => {
    const items = Array.from({ length: 10 }, (_, index) => result(`r${index}`, "assignment", index, 10, index + 1));
    const summary = resultSummary(items, "assignment");
    expect(summary.trend).toHaveLength(8);
    expect(summary.trend[0].id).toBe("r2");
    expect(summary.average).toBe(45);
  });
});

describe("formatting", () => {
  it("rounds only for display", () => {
    expect(percent(66.6667)).toBe("67%");
    expect(percent(null)).toBe("—");
    expect(score(17.5)).toBe("17.5");
    expect(score(18)).toBe("18");
    expect(score(17.25)).toBe("17.25");
  });
});

describe("latestRecap", () => {
  const at = (id: string, when: string): ReportActivity => ({ kind: "attendance", at: when, id, title: id, date: when, status: "present", mandatory: true });
  it("groups the newest Cairo day and keeps the rest", () => {
    // 22:30Z on the 3rd is already the 4th in Cairo (UTC+2).
    const items = [at("a", "2026-12-04T15:00:00Z"), at("b", "2026-12-03T22:30:00Z"), at("c", "2026-12-03T20:00:00Z")];
    const { recap, earlier } = latestRecap(items);
    expect(recap.map(item => item.id)).toEqual(["a", "b"]);
    expect(earlier.map(item => item.id)).toEqual(["c"]);
  });
  it("is empty without activity", () => {
    expect(latestRecap([])).toEqual({ day: null, recap: [], earlier: [] });
  });
});
