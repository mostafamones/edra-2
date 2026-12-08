import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/modules/content", () => ({ loadStaffStudentProgress: vi.fn(), loadStaffStudentActivity: vi.fn() }));
import { backlogHistory, inBacklog, progressOutcome, timeline, type ActivityLesson, type ProgressLesson, type StudentActivity } from "./progress";
import { invalidateStudentProgress, studentActivityKey, studentProgressKey } from "./progress-keys";

const DAY = 86_400_000;
const at = (day: number) => new Date(Date.UTC(2026, 10, 1) + day * DAY).toISOString();
const viewing = (status: ProgressLesson["viewing"]["status"], finishedAt: string | null = null, firstOpenedAt: string | null = null): ProgressLesson["viewing"] =>
  ({ status, finishedAt, firstOpenedAt, finishes: finishedAt ? [{ at: finishedAt, current: true }] : [] });
const event = (status: ProgressLesson["attendance"][number]["status"], extra: Partial<ProgressLesson["attendance"][number]> = {}): ProgressLesson["attendance"][number] =>
  ({ sessionId: crypto.randomUUID(), title: "Session", startedAt: at(0), status, mandatory: true, expected: true, replacementFor: null, replacedBy: null, ...extra });

describe("progressOutcome", () => {
  it("shows Missed only for an expected mandatory absence without attendance or completed viewing", () => {
    expect(progressOutcome({ attendance: [event("absent")], viewing: viewing("none") }).label).toBe("Missed");
    expect(progressOutcome({ attendance: [event("absent")], viewing: viewing("partial") }).label).toBe("Missed");
    expect(progressOutcome({ attendance: [event("absent")], viewing: viewing("watched", at(3)) }).label).toBe("Watched");
    expect(progressOutcome({ attendance: [event("absent", { mandatory: false })], viewing: viewing("none") }).label).toBe("Absent");
    expect(progressOutcome({ attendance: [event("absent", { expected: false })], viewing: viewing("none") }).label).toBe("Absent");
  });

  it("keeps the original absence while crediting an official replacement", () => {
    const original = event("absent", { replacedBy: "r" });
    const replacement = event("late", { expected: false, replacementFor: original.sessionId });
    expect(progressOutcome({ attendance: [original, replacement], viewing: viewing("none") }).label).toBe("Attended through replacement");
    expect(progressOutcome({ attendance: [original, replacement], viewing: viewing("watched", at(2)) }).label).toBe("Attended and watched");
  });

  it("keeps Excused, Unknown, partial, unavailable and no evidence distinct", () => {
    expect(progressOutcome({ attendance: [event("excused")], viewing: viewing("none") }).label).toBe("Excused");
    expect(progressOutcome({ attendance: [event("unknown")], viewing: viewing("none") }).label).toBe("Unknown");
    expect(progressOutcome({ attendance: [], viewing: viewing("partial") }).label).toBe("Partly watched");
    expect(progressOutcome({ attendance: [], viewing: viewing("unavailable") }).label).toBe("Viewing unavailable");
    expect(progressOutcome({ attendance: [], viewing: viewing("none") }).label).toBe("No activity recorded");
    expect(progressOutcome({ attendance: [event("present")], viewing: viewing("partial") }).label).toBe("Attended");
  });
});

const lesson = (id: string, published: number, finished: number | null, extra: Partial<ActivityLesson> = {}): ActivityLesson => ({
  id, title: id, state: "published", inPlacement: true, regular: true, enteredAt: at(published),
  access: { status: "active", expiresAt: null, grantId: null },
  viewing: finished === null ? viewing("none") : viewing("watched", at(finished), at(published)),
  expiries: [], revocations: [], ...extra,
});
const activity = (lessons: ActivityLesson[], extra: Partial<StudentActivity> = {}): StudentActivity => ({
  placedAt: at(-30), learningStartedAt: at(-30), truncated: false,
  backlog: { total: lessons.filter(inBacklog).length, locked: 0, expired: 0, revoked: 0, unavailable: 0 }, lessons, ...extra,
});

describe("backlogHistory", () => {
  it("adds four releases with no finishes, then three finishes over nine days leave one", () => {
    const data = activity([lesson("a", 0, 16), lesson("b", 4, 20), lesson("c", 9, 25), lesson("d", 13, null)]);
    const { exact, points } = backlogHistory(data, Date.parse(at(30)));
    expect(exact).toBe(true);
    expect(points.map(point => point.count)).toEqual([1, 2, 3, 4, 3, 2, 1, 1]);
    expect(points[3].at).toBe(Date.parse(at(13)));
    expect(points[6].at - points[4].at).toBe(9 * DAY);
    expect(points.at(-1)!.count).toBe(data.backlog.total);
  });

  it("counts a newly eligible lesson from placement, not from its earlier publication", () => {
    const { points } = backlogHistory(activity([lesson("old", 0, null)], { placedAt: at(10) }), Date.parse(at(20)));
    expect(points[0]).toEqual({ at: Date.parse(at(10)), count: 1 });
  });

  it("is inexact for an undated finish, unknown placement or a truncated read, without changing the current count", () => {
    const undated = lesson("x", 0, null, { viewing: viewing("watched") });
    expect(backlogHistory(activity([undated, lesson("y", 1, null)]), 0).exact).toBe(false);
    expect(backlogHistory(activity([lesson("y", 1, null)], { placedAt: null }), 0).exact).toBe(false);
    expect(backlogHistory(activity([lesson("y", 1, null)], { truncated: true }), 0).exact).toBe(false);
  });

  it("uses every lesson, not a first page of 24", () => {
    const many = Array.from({ length: 30 }, (_, index) => lesson(`l${index}`, index, null));
    const { points } = backlogHistory(activity(many), Date.parse(at(40)));
    expect(points.at(-1)!.count).toBe(30);
  });

  it("ignores optional reviews, archived lessons and unmeasurable viewing", () => {
    const data = activity([lesson("r", 0, null, { regular: false }), lesson("a", 0, null, { state: "archived" }), lesson("u", 0, null, { viewing: viewing("unavailable") })]);
    expect(backlogHistory(data, 0).points).toEqual([]);
  });
});

describe("timeline", () => {
  it("puts overlapping lessons on separate lanes and keeps close finishes at their own times", () => {
    const a = lesson("a", 0, 5); const b = lesson("b", 2, 6); const c = lesson("c", 7, 8);
    const { rows, lanes } = timeline(activity([a, b, c]));
    expect(rows.map(row => [row.lessonId, row.lane])).toEqual([["a", 0], ["b", 1], ["c", 0]]);
    expect(lanes).toBe(2);
    expect(rows.map(row => row.span)).toEqual([[0, 5], [2, 6], [7, 8]].map(([from, to]) => ({ from: Date.parse(at(from)), to: Date.parse(at(to)) })));
    expect(timeline(activity([a, c]), 3 * DAY).lanes).toBe(2);
  });

  it("plots actual expiries and no span without both dates", () => {
    const undated = lesson("u", 0, null, { viewing: viewing("watched", null, at(1)), expiries: [at(9)] });
    const { rows } = timeline(activity([undated, lesson("quiet", 0, null)]));
    expect(rows).toHaveLength(1);
    expect(rows[0].span).toBeNull();
    expect(rows[0].marks.map(mark => mark.kind)).toEqual(["opened", "expired"]);
  });
});

it("invalidates only the affected records' progress and activity", async () => {
  const client = new QueryClient();
  const keys = [studentProgressKey("a", "r1", "p", 0, ""), studentActivityKey("a", "r1", "p"), studentProgressKey("a", "r2", "p", 0, ""),
    studentProgressKey("b", "r1", "p", 0, ""), ["learning", "a", "staff-student", "r1", 0, "p"]];
  for (const key of keys) client.setQueryData(key, 1);
  await invalidateStudentProgress(client, "a", ["r1"]);
  expect(keys.map(key => client.getQueryState(key)?.isInvalidated)).toEqual([true, true, false, false, false]);
});
