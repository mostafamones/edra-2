import { expect, it } from "vitest";
import { announcedResults, assessmentSnapshot, assessmentTrend, type StudentResult } from "./results";

const result = (id: string, total = "8", maximum = "10", date = "2026-10-29T12:00:00Z"): StudentResult => ({
  id, title: id, kind: "assignment", publication: { total, max_score: maximum, published_at: date },
});

it("charts announced zero but excludes private, missing and incompatible results", () => {
  const points = announcedResults([
    result("zero", "0"), { ...result("private"), publication: null },
    { ...result("exam"), kind: "exam" }, result("missing", ""),
    result("invalid maximum", "8", "0"), result("invalid date", "8", "10", "invalid"),
  ], "assignment");
  expect(points.map(point => [point.id, point.percent])).toEqual([["zero", 0]]);
});

it("takes the latest eight announced snapshots and orders them chronologically without changing the input", () => {
  const rows = Array.from({ length: 10 }, (_, day) => result(String(day), "8", "10", `2026-10-${String(day + 1).padStart(2, "0")}T12:00:00Z`)).reverse();
  const before = rows.map(row => row.id);
  expect(announcedResults(rows, "assignment").map(point => point.id)).toEqual(["2", "3", "4", "5", "6", "7", "8", "9"]);
  expect(rows.map(row => row.id)).toEqual(before);
});

it("compares only the final two of the four newest compatible announced results", () => {
  const items = Array.from({ length: 6 }, (_, day) => result(String(day), String(day), "10", "2026-10-" + String(day + 1).padStart(2, "0") + "T12:00:00Z"));
  items.push({ ...result("other-type", "10"), kind: "exam" }, { ...result("private"), publication: null });
  const snapshot = assessmentSnapshot(items.reverse(), "assignment");
  expect(snapshot.points.map(point => point.id)).toEqual(["2", "3", "4", "5"]);
  expect(snapshot.previous?.percent).toBe(40);
  expect(snapshot.latest?.percent).toBe(50);
  expect(assessmentSnapshot([result("single", "0")], "assignment").previous).toBeUndefined();
  expect(assessmentSnapshot([], "assignment").latest).toBeUndefined();
});

it("computes average, delta, and below-50 count for one assessment type", () => {
  const trend = assessmentTrend([
    result("a1", "4", "10", "2026-10-01T12:00:00Z"),
    result("a2", "8", "10", "2026-10-08T12:00:00Z"),
    { ...result("e1", "10", "10", "2026-10-10T12:00:00Z"), kind: "exam" },
  ], "assignment");
  expect(trend.average).toBe(60);
  expect(trend.delta).toBe(40);
  expect(trend.below).toBe(1);
});

it("averages every announced type together for all", () => {
  const trend = assessmentTrend([result("a", "4"), { ...result("e", "10"), kind: "exam" }], "all");
  expect(trend.points.map(point => point.kind)).toEqual(["assignment", "exam"]);
  expect(trend.average).toBe(70);
});
