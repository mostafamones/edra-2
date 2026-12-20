import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ academies: vi.fn(), assignments: vi.fn(), exams: vi.fn(), lessons: vi.fn(), curriculum: vi.fn(), each: vi.fn() }));
vi.mock("@/modules/students/server", () => ({ listMyStudentAcademies: mocks.academies }));
vi.mock("./data", () => ({ readMyAssignments: mocks.assignments, readMyExams: mocks.exams, readMyLessons: mocks.lessons, readMyCurriculum: mocks.curriculum, eachAcademy: mocks.each }));
vi.mock("./records", () => ({}));
import { loadLearningAssignments, loadLearningExams, loadLearningHome, loadLearningLessons } from "./server";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.academies.mockResolvedValue([{ id: "a", slug: "academy", name: "Academy" }]);
  mocks.lessons.mockResolvedValue([]); mocks.curriculum.mockResolvedValue([]); mocks.assignments.mockResolvedValue([]); mocks.exams.mockResolvedValue([]); mocks.each.mockResolvedValue([]);
});
it("keeps failed and empty academy branches in the list DTO", async () => {
  const groups = [{ academy: { id: "a", slug: "academy", name: "Academy" }, items: null, hasMore: false }, { academy: { id: "b", slug: "other", name: "Other" }, items: [], hasMore: false }];
  mocks.assignments.mockResolvedValue(groups);
  const scope = { slug: "academy", page: 2 };
  expect(await loadLearningAssignments({ scope, lesson: "lesson" })).toMatchObject({ groups, scope, lesson: "lesson" });
  expect(mocks.assignments).toHaveBeenCalledWith(scope, "lesson");
  await loadLearningAssignments({ lesson: "lesson" });
  expect(mocks.assignments).toHaveBeenLastCalledWith(undefined, undefined);
});
it("loads home, courses and exam data with their academy options", async () => {
  expect(await loadLearningHome()).toMatchObject({ courses: [], due: [], awaiting: [], upcoming: [], results: [], attendance: [], failed: [], academies: [{ slug: "academy" }] });
  expect(await loadLearningLessons({ userId: "student", all: true, search: "ratio" })).toMatchObject({ groups: [], all: true, academies: [{ slug: "academy", name: "Academy" }] });
  expect(mocks.curriculum).toHaveBeenCalledWith(undefined, "ratio", true);
  expect(await loadLearningExams({})).toMatchObject({ groups: [], academies: [{ id: "a" }] });
});

const academy = { id: "a", slug: "academy", name: "Academy" };
const lesson = (id: string, completed: number) => ({ id, title: `Lesson ${id}`, access: { grantId: "grant", status: "active" }, progress: { completed, total: 3, items: [{ completed: completed > 0 }] } });
const assignment = (id: string, over = {}) => ({ id, title: `Work ${id}`, dueAt: null, lesson: { id: "u", title: "Course" }, blockedReason: null, canEdit: true, required: true, started: false, receipt: null, result: null, ...over });
const exam = (examId: string, action: string) => ({ examId, title: `Exam ${examId}`, timeLimitMinutes: 30, opensAt: "2030-01-01T00:00:00Z", closesAt: "2030-02-01T00:00:00Z", actualClosesAt: "2030-02-02T00:00:00Z", phase: "open", action });

it("filters, cuts and projects the home lists to the rendered fields", async () => {
  mocks.lessons.mockResolvedValue([{ academy, hasMore: false, items: [...Array.from({ length: 6 }, (_, index) => lesson(`s${index}`, 1)), lesson("done", 3), lesson("fresh", 0)] }]);
  mocks.assignments.mockResolvedValue([{ academy, hasMore: false, items: [
    assignment("late", { dueAt: "2030-03-01T00:00:00Z" }), assignment("soon", { dueAt: "2030-01-01T00:00:00Z" }), assignment("undated"),
    assignment("sent", { receipt: { submittedAt: "x", late: false } }), assignment("graded", { result: { total: "1", maxScore: "2", feedback: "f", publishedAt: "x" } }), assignment("blocked", { blockedReason: "assignment_closed" }),
  ] }]);
  mocks.exams.mockResolvedValue([{ academy, hasMore: false, items: [exam("open", "start"), exam("soon", "not_yet_open"), exam("done", "submitted")] }]);
  const home = await loadLearningHome();
  const tag = { name: "Academy", slug: "academy" };
  expect(home.courses).toHaveLength(8);
  expect(home.courses.find((row) => row.id === "s0")).toEqual({ id: "s0", title: "Lesson s0", academy: tag, completed: 1, total: 3, started: true });
  expect(home.courses.find((row) => row.id === "fresh")).toMatchObject({ started: false, completed: 0 });
  const order = home.due.map((row) => row.id);
  expect(order).toEqual(["soon", "late", "undated"]);
  expect(home.due[0]).toEqual({ id: "soon", title: "Work soon", academy: tag, dueAt: "2030-01-01T00:00:00Z", status: { label: "Not started", tone: "outline" } });
  // Submitted without an announced result; graded and blocked work is left out.
  expect(home.awaiting).toEqual([{ id: "sent", title: "Work sent", academy: tag, submittedAt: "x" }]);
  expect(home.upcoming).toEqual([
    { examId: "open", title: "Exam open", academy: tag, action: "start", opensAt: null },
    { examId: "soon", title: "Exam soon", academy: tag, action: "not_yet_open", opensAt: "2030-01-01T00:00:00Z" },
  ]);
  const wire = JSON.stringify(home);
  for (const dropped of ["grant", "actualClosesAt", "phase", "publishedAt", "feedback", "canEdit", "receipt", "\"late\":", "\"a\""]) expect(wire).not.toContain(dropped);
});
it("projects assignment and exam lists, keeping the course title for a filtered page", async () => {
  mocks.assignments.mockResolvedValue([{ academy, hasMore: false, items: [assignment("w", { result: { total: "1", maxScore: "2", feedback: "f", publishedAt: "x" }, dueAt: "2030-01-01T00:00:00Z" })] }]);
  mocks.exams.mockResolvedValue([{ academy, hasMore: false, items: [exam("e", "no_new_starts"), exam("r", "resume")] }]);
  const scoped = await loadLearningAssignments({ scope: { slug: "academy", page: 1 }, lesson: "u" });
  expect(scoped.course).toBe("Course");
  expect(scoped.groups[0].items).toEqual([{
    id: "w", title: "Work w", dueAt: "2030-01-01T00:00:00Z", required: true, lesson: null,
    status: { label: "Result announced", tone: "default" }, started: false, submitted: null, score: { total: "1", maxScore: "2" },
  }]);
  expect((await loadLearningAssignments({})).groups[0].items![0]).toMatchObject({ lesson: { id: "u", title: "Course" } });
  const exams = (await loadLearningExams({})).groups[0].items!;
  expect(exams).toEqual([
    { examId: "e", title: "Exam e", action: "no_new_starts", timeLimitMinutes: 30, opensAt: null, closesAt: null },
    { examId: "r", title: "Exam r", action: "resume", timeLimitMinutes: 30, opensAt: null, closesAt: "2030-02-01T00:00:00Z" },
  ]);
  expect(JSON.stringify([scoped, exams])).not.toMatch(/publishedAt|feedback|canEdit|actualClosesAt|phase/);
});

it("tags results and attendance with their academy and reports unreadable academies", async () => {
  const other = { id: "b", slug: "other", name: "Other", access: "suspended", participationType: "in_person" };
  const result = { kind: "exam", id: "e", title: "Exam", total: "8", maxScore: "10", feedback: null, publishedAt: "2030-01-01T00:00:00Z", correctedAt: null };
  mocks.each
    .mockResolvedValueOnce([{ academy: { ...academy, access: "active" }, data: [result], failed: false }, { academy: other, data: [result], failed: false }])
    .mockResolvedValueOnce([{ academy: other, data: null, failed: true }]);
  const home = await loadLearningHome();
  expect(mocks.each).toHaveBeenNthCalledWith(1, undefined, expect.any(Function));
  expect(home.results).toEqual([
    { ...result, academy: { slug: "academy", name: "Academy" }, href: expect.stringContaining("exams/e") },
    // A suspended academy's result stays readable but does not link.
    { ...result, academy: { slug: "other", name: "Other" }, href: null },
  ]);
  expect(home.attendance).toEqual([]);
  expect(home.unread).toEqual({ results: [], attendance: ["other"] });
  expect(home.failed).toEqual([{ slug: "other", name: "Other" }]);
});
