import { describe, expect, it } from "vitest";

import { occurrenceTitle } from "./name";

describe("occurrenceTitle", () => {
  const session = { scheduleId: "s1", scheduleTitle: "Preparatory 3 A 1", startedAt: "2026-12-03T22:30:00Z" };

  it("uses the name of the schedule's occurrence on the session's Cairo start date", () => {
    // 22:30 UTC on Dec 3 is already Dec 4 in Cairo.
    expect(occurrenceTitle([
      { schedule_id: "s1", occurs_on: "2026-12-03", name: "Wrong day" },
      { schedule_id: "s2", occurs_on: "2026-12-04", name: "Other schedule" },
      { schedule_id: "s1", occurs_on: "2026-12-04", name: "Algebra review" },
    ], session)).toBe("Algebra review");
  });

  it("falls back to the schedule title when unnamed or not loaded", () => {
    expect(occurrenceTitle([], session)).toBe("Preparatory 3 A 1");
    expect(occurrenceTitle(undefined, session)).toBe("Preparatory 3 A 1");
  });
});
