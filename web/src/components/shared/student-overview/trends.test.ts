import { expect, it } from "vitest";
import { weeklyResultAverage } from "./trends";

const result = (id: string, total: string, max: string, at: string) => ({ id, title: id, kind: "assignment", publication: { total, max_score: max, published_at: at } });

it("averages announced results per academy-time Sunday week and leaves empty weeks as gaps", () => {
  const weeks = weeklyResultAverage([
    // Saturday 22:30 UTC is already Sunday in Cairo, so it opens the second week.
    result("a", "8", "10", "2030-01-05T22:30:00Z"),
    result("b", "6", "10", "2030-01-07T10:00:00Z"),
    result("c", "5", "10", "2030-01-02T10:00:00Z"),
    result("d", "9", "10", "2030-01-21T10:00:00Z"),
    result("skip", "5", "0", "2030-01-21T10:00:00Z"),
    { id: "none", title: "none", kind: "exam", publication: null },
  ], new Date("2030-01-22T10:00:00Z"));
  expect(weeks).toEqual([
    { week: "2029-12-30", average: 50, count: 1 },
    { week: "2030-01-06", average: 70, count: 2 },
    { week: "2030-01-13", average: null, count: 0 },
    { week: "2030-01-20", average: 90, count: 1 },
  ]);
  expect(weeklyResultAverage([])).toEqual([]);
});
