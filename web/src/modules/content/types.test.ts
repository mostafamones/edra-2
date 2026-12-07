import { describe, expect, it } from "vitest";
import { canEditLesson, documentSchema, arrangeLessons, isLessonInReview, matchesLabels, matchesStatuses, materialSummary, prerequisiteName, unattachedUploads, type ContentItem } from "./types";

describe("content trust boundaries", () => {
  it("matches any selected label, or only unlabeled lessons instead", () => {
    expect(matchesLabels([], { labels: [], unlabeled: false })).toBe(true);
    expect(matchesLabels(["a", "b"], { labels: ["b", "c"], unlabeled: false })).toBe(true);
    expect(matchesLabels(["a"], { labels: ["c"], unlabeled: false })).toBe(false);
    expect(matchesLabels(["a"], { labels: [], unlabeled: true })).toBe(false);
    expect(matchesLabels([], { labels: [], unlabeled: true })).toBe(true);
  });
  it("matches a published lesson awaiting review under either status", () => {
    const pending = { state: "published" as const, review_requested_at: "2026-10-01" };
    expect(matchesStatuses(pending, ["review"])).toBe(true);
    expect(matchesStatuses(pending, ["published"])).toBe(true);
    expect(matchesStatuses(pending, ["draft"])).toBe(false);
    expect(matchesStatuses({ state: "draft", review_requested_at: null }, [])).toBe(false);
  });
  it("arranges lessons by group and order, newest created first by default", () => {
    const lesson = (title: string, state: "draft" | "published", program: string, created_at: string) => ({ state, program, created_at, draft: { title, description: "", accessDays: 7, items: [] } });
    const lessons = [lesson("Lesson 10", "published", "Grade 10", "2026-01-02"), lesson("Lesson 2", "draft", "Grade 2", "2026-01-03"), lesson("Lesson 1", "published", "Grade 2", "2026-01-01")];
    const titles = (group: { lessons: typeof lessons }) => group.lessons.map(u => u.draft.title);
    const arrange = (view: Parameters<typeof arrangeLessons>[1]) => arrangeLessons(lessons, view, u => u.program);
    expect(arrange({ group: "none", sort: "created" }).map(titles)).toEqual([["Lesson 2", "Lesson 10", "Lesson 1"]]);
    expect(arrange({ group: "none", sort: "updated" }).map(titles)).toEqual([["Lesson 10", "Lesson 2", "Lesson 1"]]);
    expect(arrange({ group: "none", sort: "title" }).map(titles)).toEqual([["Lesson 1", "Lesson 2", "Lesson 10"]]);
    expect(arrange({ group: "status", sort: "updated" }).map(g => g.label)).toEqual(["Draft", "Published"]);
    expect(arrange({ group: "program", sort: "title" }).map(g => [g.label, ...titles(g)])).toEqual([["Grade 2", "Lesson 1", "Lesson 2"], ["Grade 10", "Lesson 10"]]);
  });
  it("marks an assessment answered once any answer sits under it, and counts attached documents as files", () => {
    const items = [
      { kind: "explanation", title: "Intro" }, { kind: "document", title: "Notes", attached: true },
      { kind: "assessment", title: "Exam A", assessmentKind: "exam", assessmentId: "a" }, { kind: "assessment", title: "Exam B", assessmentKind: "exam", assessmentId: "b" },
      { kind: "answer", title: "Answer", assessmentKind: "exam", assessmentId: "a" },
    ] as ContentItem[];
    expect(materialSummary(items)).toEqual({ videos: [{ title: "Intro" }], assignments: [], exams: [{ title: "Exam A", answered: true }, { title: "Exam B", answered: false }], files: [{ title: "Notes" }] });
  });
  it("names prerequisites from the source lesson, surviving removed assessments and lessons", () => {
    const lessons = [{ id: "u", draft: { title: "Algebra", description: "", accessDays: 7, items: [{ id: "i", kind: "assessment", title: "Exam A", assessmentKind: "exam", assessmentId: "a" }] as ContentItem[] } }];
    expect(prerequisiteName({ lessonId: "u", kind: "access" }, lessons)).toBe("Algebra");
    expect(prerequisiteName({ lessonId: "u", kind: "exam", assessmentId: "a" }, lessons)).toBe("Exam A · Algebra");
    expect(prerequisiteName({ lessonId: "u", kind: "assignment", assessmentId: "gone" }, lessons)).toBe("Assignment · Algebra");
    expect(prerequisiteName({ lessonId: "gone", kind: "access" }, lessons)).toBe("Unavailable lesson");
  });
  it("accepts lesson-only requirements and requires assessment IDs only for submissions", () => {
    const base = { title: "Lesson", description: "", items: [] };
    const lessonId = crypto.randomUUID();
    expect(documentSchema.safeParse({ ...base, prerequisites: [{ lessonId, kind: "access" }] }).success).toBe(true);
    expect(documentSchema.safeParse({ ...base, prerequisites: [{ lessonId, kind: "exam" }] }).success).toBe(false);
    // Stored quiz references (converted to exams with the same id) read as exams.
    const legacy = documentSchema.parse({ ...base, items: [{ id: lessonId, kind: "assessment", title: "Old", assessmentKind: "quiz", assessmentId: lessonId }],
      prerequisites: [{ lessonId, kind: "quiz", assessmentId: lessonId }] });
    expect([legacy.items[0].assessmentKind, legacy.prerequisites?.[0].kind]).toEqual(["exam", "exam"]);
    expect(documentSchema.safeParse({ ...base, prerequisites: [{ lessonId, kind: "access", assessmentId: crypto.randomUUID() }] }).success).toBe(false);
    // Documents saved before the Lesson rename keep `unitId` and read as `lessonId`.
    expect(documentSchema.parse({ ...base, prerequisites: [{ unitId: lessonId, kind: "access" }] }).prerequisites).toEqual([{ lessonId, kind: "access" }]);
    expect(documentSchema.safeParse({ ...base, prerequisites: [{ unitId: lessonId, lessonId, kind: "access" }] }).success).toBe(false);
  });
  it("recovers registered uploads after unsaved material is lost without importing another lesson's files", () => {
    const uploaded = { id: crypto.randomUUID(), lesson_id: "this-lesson", status: "ready" };
    const other = { id: crypto.randomUUID(), lesson_id: "another-lesson", status: "ready" };
    const item: ContentItem = { id: crypto.randomUUID(), kind: "explanation", title: "Lesson", assetId: uploaded.id };
    expect(unattachedUploads([uploaded, other], "this-lesson", [item])).toEqual([]);
    // Reloading the saved empty draft keeps the original provider-backed upload recoverable.
    expect(unattachedUploads([uploaded, other], "this-lesson", [])).toEqual([uploaded]);
    expect(unattachedUploads([uploaded, other], "another-lesson", [])).toEqual([other]);
  });
  it("accepts empty drafts and optional descriptions, but requires a title", () => {
    expect(documentSchema.safeParse({ title: "Lesson", description: "", items: [] }).success).toBe(true);
    expect(documentSchema.safeParse({ title: " ", description: "", items: [] }).success).toBe(false);
  });
  it("requires media references and assessment identity on answers", () => {
    expect(documentSchema.safeParse({ title: "Lesson", description: "", items: [{ id: crypto.randomUUID(), kind: "answer", title: "Solution", assetId: crypto.randomUUID() }] }).success).toBe(false);
  });
  it("rejects repeated material identities", () => {
    const item = { id: crypto.randomUUID(), kind: "document", title: "Notes", assetId: crypto.randomUUID() };
    expect(documentSchema.safeParse({ title: "Lesson", description: "", items: [item, item] }).success).toBe(false);
  });
  it("instructors edit their own drafts and published lessons, including in review", () => {
    const lesson = { created_by: "owner", published_revision: 0, state: "review" as const };
    expect(canEditLesson(lesson, "owner", false)).toBe(true);
    expect(canEditLesson(lesson, "other", false)).toBe(false);
    expect(canEditLesson({ ...lesson, state: "published", published_revision: 1 }, "owner", false)).toBe(true);
    expect(canEditLesson({ ...lesson, published_revision: 1 }, "other", false)).toBe(false);
    expect(canEditLesson({ ...lesson, state: "archived" }, "owner", false)).toBe(false);
    expect(canEditLesson({ ...lesson, published_revision: 1 }, "manager", true)).toBe(true);
    expect(canEditLesson({ ...lesson, state: "archived" }, "manager", true)).toBe(false);
  });
  it("reads legacy lessons with seven days and retains configured durations", () => {
    const legacy = { title: "Revision", description: "", items: [] };
    expect(documentSchema.parse(legacy).accessDays).toBe(7);
    expect(documentSchema.parse({ ...legacy, accessDays: 45 }).accessDays).toBe(45);
    for (const accessDays of [0, -1, 1.5, null, "30", 2147483648]) {
      expect(documentSchema.safeParse({ ...legacy, accessDays }).success).toBe(false);
    }
  });
  it("includes published changes in review without changing publication visibility", () => {
    expect(isLessonInReview({ state: "published", review_requested_at: "2026-10-21T00:00:00Z" })).toBe(true);
    expect(isLessonInReview({ state: "published", review_requested_at: null })).toBe(false);
    expect(isLessonInReview({ state: "review", review_requested_at: null })).toBe(true);
    expect(isLessonInReview({ state: "draft", review_requested_at: null })).toBe(false);
  });
});
