import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/modules/content", () => ({ loadStaffStudentProgress: vi.fn(), loadStaffStudentActivity: vi.fn() }));
import { progressOutcome, timeline, type ActivityLesson, type ProgressLesson, type StudentActivity } from "./progress";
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
  expiries: [], revocations: [], extensions: [], ...extra,
});
const activity = (lessons: ActivityLesson[], extra: Partial<StudentActivity> = {}): StudentActivity => ({
  placedAt: at(-30), learningStartedAt: at(-30), truncated: false,
  backlog: { total: 0, locked: 0, expired: 0, revoked: 0, unavailable: 0 }, lessons, ...extra,
});

describe("timeline", () => {
  it("gives each opened lesson one row from open to dated finish, in start order", () => {
    const rows = timeline(activity([lesson("b", 2, 6), lesson("a", 0, 5), lesson("quiet", 1, null)]));
    expect(rows.map(row => [row.lessonId, row.opened, row.finished])).toEqual([["a", Date.parse(at(0)), Date.parse(at(5))], ["b", Date.parse(at(2)), Date.parse(at(6))]]);
  });

  it("keeps an undated finish, earlier material and actual expiries without inventing dates", () => {
    const undated = lesson("u", 0, null, { viewing: { status: "watched", finishedAt: null, firstOpenedAt: at(1), finishes: [{ at: at(2), current: false }] }, expiries: [at(9)] });
    const [row] = timeline(activity([undated]));
    expect(row).toMatchObject({ opened: Date.parse(at(1)), finished: null, watched: true, earlierFinishes: [Date.parse(at(2))], expiries: [Date.parse(at(9))] });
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
