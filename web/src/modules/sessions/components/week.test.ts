import { describe, expect, it } from "vitest";

import { formatWeek, shiftDate, weekStart } from "./format";

describe("history weeks", () => {
  it("starts weeks on Sunday and shifts across months", () => {
    expect(weekStart("2026-11-29")).toBe("2026-11-29"); // Sunday
    expect(weekStart("2026-12-05")).toBe("2026-11-29"); // Saturday
    expect(weekStart("2026-11-28")).toBe("2026-11-22");
    expect(shiftDate("2026-11-29", -7)).toBe("2026-11-22");
  });

  it("labels a week range", () => {
    expect(formatWeek("2026-11-22")).toMatch(/^Nov 22\s*–\s*28, 2026$/);
    expect(formatWeek("2026-11-29")).toMatch(/^Nov 29\s*–\s*Dec 5, 2026$/);
  });
});
