import { describe, expect, it } from "vitest";

import { templateParameters } from "./templates";

const base = { academy: "Nile Academy", student: "Sara\nAli", title: "Physics  —   Week 3" };

describe("templateParameters", () => {
  it("orders each template's body parameters and strips characters WhatsApp rejects", () => {
    expect(templateParameters("absence", { ...base, date: "2026-11-01T08:00:00Z" })).toEqual(["Sara Ali", "Nile Academy", "Physics — Week 3", "Sun, 1 Nov 2026"]);
    expect(templateParameters("absence_correction", { ...base, date: "2026-11-01T08:00:00Z", status: "excused" }).at(-1)).toBe("Excused");
    expect(templateParameters("recovery", { ...base, date: "2026-11-01T08:00:00Z", lessons: ["Forces", "Motion"] }).at(-1)).toBe("Forces, Motion");
  });

  it("delivers recovery messages queued before the Lesson rename", () => {
    const queued = { ...base, units: ["Forces", "Motion"] };
    expect(templateParameters("recovery", queued).at(-1)).toBe("Forces, Motion");
    expect(templateParameters("recovery", { ...queued, lessons: ["Energy"] }).at(-1)).toBe("Energy");
  });

  it("keeps the previous and corrected marks of a score correction", () => {
    expect(templateParameters("result", { ...base, type: "exam", score: 17.5, maxScore: 20 })).toEqual(["Sara Ali", "Nile Academy", "Exam", "Physics — Week 3", "17.5/20"]);
    expect(templateParameters("result_correction", { ...base, type: "assignment", score: 18, maxScore: 20, previousScore: 0 }).slice(2))
      .toEqual(["Assignment", "Physics — Week 3", "0/20", "18/20"]);
  });
});
