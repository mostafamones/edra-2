import { describe, expect, it } from "vitest";

import type { StudentAssignmentSummary } from "@/modules/assignments/student/types";
import type { CurriculumLesson } from "@/modules/content/server";
import type { StudentExamSummary } from "@/modules/exams/student/types";

import { artworkIndex, type MergedCurriculum } from "../units";
import { projectStudentSearch, type AcademySearchSource } from "./project";

const A1 = "8f1d2c3b-1111-4222-8333-444455556666";
const U1 = "11111111-1111-4111-8111-111111111111";
const S1 = "22222222-2222-4222-8222-222222222222";
const L1 = "33333333-3333-4333-8333-333333333331";
const L2 = "33333333-3333-4333-8333-333333333332";
const L3 = "33333333-3333-4333-8333-333333333333";
const AS1 = "44444444-4444-4444-8444-444444444441";
const EX1 = "55555555-5555-4555-8555-555555555551";

function lesson(overrides: Partial<Extract<CurriculumLesson, { upcoming: null }>> & { id: string; title: string }): CurriculumLesson {
  return {
    id: overrides.id,
    title: overrides.title,
    path: overrides.path ?? [{ id: U1, name: "Essay structure" }],
    upcoming: null,
    publishedAt: "2026-10-01T10:00:00Z",
    access: overrides.access ?? { status: "active", expiresAt: null, grantId: null },
    progress: overrides.progress ?? { items: [], completed: 0, total: 1 },
    blocker: overrides.blocker ?? null,
  } as CurriculumLesson;
}

const curriculum: MergedCurriculum = {
  lessons: [
    lesson({
      id: L1,
      title: "Planning an essay",
      path: [{ id: U1, name: "Essay structure" }, { id: S1, name: "Drafting section" }],
    }),
    lesson({
      id: L2,
      title: "Thesis statements",
      path: [{ id: U1, name: "Essay structure" }, { id: S1, name: "Drafting section" }],
    }),
    lesson({
      id: L3,
      title: "Revoked essay workshop",
      path: [{ id: U1, name: "Essay structure" }],
      access: { status: "revoked", expiresAt: null, grantId: null },
    }),
  ],
  resumeId: L1,
  spotlightExpand: [],
  truncated: false,
};

const assignments: StudentAssignmentSummary[] = [
  {
    id: AS1,
    title: "Essay planning",
    dueAt: "2026-12-20T18:00:00Z",
    lesson: { id: L1, title: "Planning an essay" },
    blockedReason: null,
    canEdit: true,
    required: true,
    started: false,
    receipt: null,
    result: null,
  },
];

const exams: StudentExamSummary[] = [
  {
    examId: EX1,
    title: "Essay midterm exam",
    timeLimitMinutes: 45,
    opensAt: "2026-12-21T08:00:00Z",
    closesAt: "2026-12-21T12:00:00Z",
    actualClosesAt: "2026-12-21T12:15:00Z",
    phase: "open",
    action: "start",
  },
];

const source: AcademySearchSource = {
  academyId: A1,
  academyName: "Atlas English",
  curriculum,
  art: artworkIndex({
    academy: null,
    sections: [{ id: U1, artwork: "languages/open-book", color: "#5B21B6" }],
    lessons: [],
  }),
  assignments,
  exams,
};

describe("projectStudentSearch", () => {
  it("deduplicates unit name matches while emitting individual matching lessons", () => {
    const result = projectStudentSearch([source], "Essay", "all");
    const units = result.lessons.filter((item) => item.kind === "unit");
    const lessons = result.lessons.filter((item) => item.kind === "lesson");

    // Unit "Essay structure" has 3 lessons under it, yet must appear ONCE.
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({
      kind: "unit",
      id: U1,
      academyId: A1,
      academyName: "Atlas English",
      title: "Essay structure",
    });

    // Only lessons whose own title matches "Essay" appear (not "Thesis statements").
    expect(lessons.map((l) => l.title)).toEqual(["Planning an essay", "Revoked essay workshop"]);
    expect(lessons[0]).toMatchObject({ unitId: U1, unitTitle: "Essay structure", sectionId: S1, sectionTitle: "Drafting section" });
    expect(lessons[1]).toMatchObject({ state: "revoked" });

    // Work matches both assignment and exam.
    expect(result.work.map((w) => [w.kind, w.title])).toEqual([
      ["assignment", "Essay planning"],
      ["exam", "Essay midterm exam"],
    ]);
  });

  it("returns matching nested sections for direct unit-section navigation", () => {
    const result = projectStudentSearch([source], "Drafting", "lessons");
    expect(result.lessons).toEqual([
      expect.objectContaining({
        kind: "section",
        id: S1,
        unitId: U1,
        unitTitle: "Essay structure",
        title: "Drafting section",
      }),
    ]);
    expect(result.work).toEqual([]);
  });

  it("respects type filter (lessons vs work)", () => {
    const onlyLessons = projectStudentSearch([source], "Essay", "lessons");
    expect(onlyLessons.lessons.length).toBeGreaterThan(0);
    expect(onlyLessons.work).toEqual([]);

    const onlyWork = projectStudentSearch([source], "Essay", "work");
    expect(onlyWork.lessons).toEqual([]);
    expect(onlyWork.work).toHaveLength(2);
  });

  it("returns recent units and authorized IDs excluding revoked lessons when query is empty", () => {
    const initial = projectStudentSearch([source], "", "all");
    expect(initial.lessons).toEqual([]);
    expect(initial.work).toEqual([]);
    expect(initial.recentUnits).toHaveLength(1);
    expect(initial.recentUnits[0]).toMatchObject({ unitId: U1, title: "Essay structure", academyName: "Atlas English" });
    expect(initial.authorized).toEqual({
      units: [`${A1}:${U1}`],
      lessons: [`${A1}:${L1}`, `${A1}:${L2}`],
      assignments: [`${A1}:${AS1}`],
      exams: [`${A1}:${EX1}`],
      announcements: [],
      academicNotes: [],
    });
  });
});
