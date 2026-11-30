import { describe, expect, it } from "vitest";

import { formatDays, formatWeek, shiftDate, weekStart } from "./format";

describe("history weeks", () => {
  it("starts weeks on Sunday and shifts across months", () => {
    expect(weekStart("2026-11-29")).toBe("2026-11-29"); // Sunday
    expect(weekStart("2026-12-05")).toBe("2026-11-29"); // Saturday
    expect(weekStart("2026-11-28")).toBe("2026-11-22");
    expect(shiftDate("2026-11-29", -7)).toBe("2026-11-22");
  });

  it("labels a week range", () => {
    expect(formatWeek("2026-11-22")).toBe("22 Nov – 28 Nov");
    expect(formatWeek("2026-11-29")).toBe("29 Nov – 5 Dec");
    expect(formatDays("2026-11-03", "2026-11-03")).toBe("3 Nov");
  });
});

describe("startsIn", () => {
  it("counts down to the planned start", async () => {
    const { startsIn } = await import("./today");
    expect(startsIn("10:30", "2026-11-30 10:05:00")).toBe("in 25 min");
    expect(startsIn("12:00:00", "2026-11-30 10:00:00")).toBe("in 2 h");
    expect(startsIn("11:10", "2026-11-30 10:05:00")).toBe("in 1 h 5 min");
    expect(startsIn("10:00", "2026-11-30 10:05:00")).toBe("Now");
  });
});
