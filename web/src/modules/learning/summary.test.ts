import { describe, expect, it } from "vitest";
import { attendanceRate, resultsAverage } from "./summary";

describe("home summary", () => {
  it("counts mandatory sessions only, late as attended and excused not at all", () => {
    expect(attendanceRate([
      { items: [{ status: "present", mandatory: true }, { status: "late", mandatory: true }, { status: "absent", mandatory: true }, { status: "excused", mandatory: true }] },
      { items: [{ status: "absent", mandatory: false }] },
      { items: null },
    ])).toEqual({ rate: 67, attended: 2, total: 3 });
    expect(attendanceRate([{ items: [] }])).toBeNull();
  });

  it("averages percentages and skips results without a maximum", () => {
    expect(resultsAverage([{ items: [{ total: "8", maxScore: "10" }, { total: "30", maxScore: "50" }, { total: "5", maxScore: "0" }] }, { items: null }])).toEqual({ average: 70, count: 2 });
    expect(resultsAverage([])).toBeNull();
  });
});
