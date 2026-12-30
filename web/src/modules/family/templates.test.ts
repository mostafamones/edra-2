import { describe, expect, it } from "vitest";

import { templateParameters, templateValues } from "./templates";

const base = { academy: "Nile Academy", student: "Sara\nAli", title: "Physics  —   Week 3" };

describe("templateParameters", () => {
  it("orders each template's body parameters and strips characters WhatsApp rejects", () => {
    expect(templateParameters("absence", { ...base, date: "2026-11-01T08:00:00Z" })).toEqual(["Sara Ali", "Nile Academy", "Physics — Week 3", "10:00 AM"]);
    expect(templateParameters("absence_correction", { ...base, date: "2026-11-01T08:00:00Z", status: "late" }).at(-1)).toBe("late");
    expect(templateParameters("present", { ...base, date: "2026-11-01T08:00:00Z" })).toHaveLength(4);
    expect(templateParameters("recovery", { ...base, date: "2026-11-01T08:00:00Z", lessons: ["Forces", "Motion"] }).at(-1)).toBe("Forces, Motion");
  });

  it("delivers recovery messages queued before the Lesson rename", () => {
    const queued = { ...base, units: ["Forces", "Motion"] };
    expect(templateParameters("recovery", queued).at(-1)).toBe("Forces, Motion");
    expect(templateParameters("recovery", { ...queued, lessons: ["Energy"] }).at(-1)).toBe("Energy");
  });

  it("keeps the previous and corrected marks of a score correction", () => {
    expect(templateParameters("result", { ...base, type: "exam", score: 17.5, maxScore: 20 })).toEqual(["Sara Ali", "Nile Academy", "exam", "Physics — Week 3", "17.5/20"]);
    expect(templateParameters("result_correction", { ...base, type: "assignment", score: 18, maxScore: 20, previousScore: 0 }).slice(2))
      .toEqual(["assignment", "Physics — Week 3", "0/20", "18/20"]);
  });
});

describe("templateValues", () => {
  it("names each value, keeps positions for own templates, and adds the arrival time only after a check-in", () => {
    const values = templateValues("late", { ...base, date: "2026-11-01T08:00:00Z", checkedInAt: "2026-11-01T08:12:00Z" });
    expect(values).toMatchObject({ student: "Sara Ali", "1": "Sara Ali", session: "Physics — Week 3", "3": "Physics — Week 3", time: "10:00 AM", arrival_time: "10:12 AM" });
    expect(templateValues("late", { ...base, date: "2026-11-01T08:00:00Z", checkedInAt: null })).not.toHaveProperty("arrival_time");
    expect(templateValues("absence", { ...base, checkedInAt: "2026-11-01T08:12:00Z" })).not.toHaveProperty("arrival_time");
    expect(templateValues("result_correction", { ...base, type: "exam", score: 18, maxScore: 20, previousScore: 16 }))
      .toMatchObject({ previous_score: "16/20", score: "18/20" });
  });
});

describe("Arabic parameters", () => {
  it("labels statuses, types and lessons in Arabic", () => {
    expect(templateParameters("absence_correction", { ...base, date: "2026-11-01T08:00:00Z", status: "present" }, "ar").at(-1)).toBe("حضور");
    expect(templateParameters("result", { ...base, type: "exam", score: 18, maxScore: 20 }, "ar").slice(2)).toEqual(["امتحان", "Physics — Week 3", "18/20"]);
    expect(templateParameters("recovery", { ...base, lessons: ["Forces", "Motion"] }, "ar").at(-1)).toBe("Forces، Motion");
    expect(templateParameters("absence", { ...base, date: "2026-11-01T08:00:00Z" }, "ar").at(-1)).toBe("10:00 ص");
    expect(templateParameters("absence_correction", { ...base, date: "2026-11-01T08:00:00Z", status: "late" }, "ar")[3]).toMatch(/2026/);
  });
});
