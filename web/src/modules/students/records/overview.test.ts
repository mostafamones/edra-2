import { expect, it, vi } from "vitest";
vi.mock("@/modules/content", () => ({ loadStaffStudentLearning: vi.fn() }));
vi.mock("@/modules/attendance", () => ({ loadStudentAttendance: vi.fn() }));
vi.mock("@/modules/assessments", () => ({ loadStudentAssessments: vi.fn() }));
import {
  attendanceWindowRate,
  awaitingMarking,
  expiredUnfinishedUnit,
  expiredUnfinishedUnits,
  learningPreview,
  learningSnapshot,
  missingAssessments,
  pendingCorrections,
  unitCompleted,
  weeklyAttendanceTrend,
  type StudentAssessmentData,
  type StudentUnit,
} from "./overview";

const unit = (id: string, status: StudentUnit["access"]["status"], completed = 0, total = 5): StudentUnit => ({
  id, title: id, access: { status, expiresAt: null, grantId: null }, progress: { completed, total, items: [] },
});

it("keeps completion independent of access, without completing an empty unit", () => {
  expect(unitCompleted(unit("empty", "active", 0, 0))).toBe(false);
  expect(unitCompleted(unit("finished", "revoked", 5))).toBe(true);
  expect(expiredUnfinishedUnit([unit("empty", "expired", 0, 0), unit("done", "expired", 5), unit("partial", "expired", 2)])?.id).toBe("partial");
  expect(expiredUnfinishedUnits([unit("done", "expired", 5), unit("a", "expired", 2), unit("b", "expired", 1)]).map(u => u.id)).toEqual(["a", "b"]);
});

it("prioritizes unfinished expired work within the supplied page and preserves source order", () => {
  const units = [unit("locked", "locked"), unit("complete", "active", 5), unit("active", "active", 2), unit("expired", "expired", 1)];
  const before = units.map(item => item.id);
  const preview = learningPreview(units);
  expect(preview.unfinished.map(item => item.id)).toEqual(["expired", "active"]);
  expect(preview.completed.map(item => item.id)).toEqual(["complete"]);
  expect(units.map(item => item.id)).toEqual(before);
});

it("flags only actually submitted work with incomplete marking, pending corrections, and missing work", () => {
  const item = (id: string, work: string, complete = false, score: string | null = null, publicationState: string | null = null): StudentAssessmentData["items"][number] => ({
    id, title: id, kind: "assignment", work, complete, score, maximum: "20", publication: null, publicationState,
  });
  expect(awaitingMarking([item("expected", "expected"), item("attempt", "in_progress"), item("unmarked", "submitted"), item("partial", "late", false, "0"), item("marked", "submitted", true, "0")]).map(row => row.id)).toEqual(["unmarked", "partial"]);
  expect(pendingCorrections([item("ok", "submitted", true, "15", "published"), item("diff", "submitted", true, "16", "pending_correction")]).map(row => row.id)).toEqual(["diff"]);
  expect(missingAssessments([item("exp", "expected"), item("nr", "not_received"), item("mis", "missing"), item("sub", "submitted")]).map(row => row.id)).toEqual(["nr", "mis"]);
});

it("buckets finalized mandatory attendance into Sunday-start weeks and leaves empty weeks null", () => {
  const weeks = weeklyAttendanceTrend(
    [
      { session_id: "s1", session_started_at: "2026-10-12T10:00:00Z", status: "present", mandatory: true },
      { session_id: "s2", session_started_at: "2026-10-14T10:00:00Z", status: "absent", mandatory: true },
      { session_id: "s3", session_started_at: "2026-10-15T10:00:00Z", status: "absent", mandatory: false },
      { session_id: "s4", session_started_at: "2026-10-27T10:00:00Z", status: "late", mandatory: true },
      { session_id: "s5", session_started_at: "2026-10-28T10:00:00Z", status: "excused", mandatory: true },
    ],
    new Date("2026-10-29T12:00:00Z"),
  );
  expect(weeks.map(w => [w.week, w.rate, w.sessions])).toEqual([
    ["2026-10-11", 50, 2],
    ["2026-10-18", null, 0],
    ["2026-10-25", 100, 2],
  ]);
  expect(attendanceWindowRate(weeks)).toBe(67);
  expect(attendanceWindowRate([weeks[1]])).toBeNull();
});

it("summarizes loaded unit access, item completion, and video watch duration", () => {
  const snapshot = learningSnapshot({
    total: 3,
    started: 2,
    completed: 1,
    units: [
      {
        id: "u2",
        title: "Newest",
        access: { status: "active", expiresAt: null, grantId: null },
        progress: { completed: 1, total: 2, items: [{ itemId: "v1", completed: true, watchedSeconds: 150, durationSeconds: 100 }] },
      },
      {
        id: "u1",
        title: "Oldest",
        access: { status: "expired", expiresAt: null, grantId: null },
        progress: { completed: 1, total: 2, items: [{ itemId: "v2", completed: false, watchedSeconds: 30, durationSeconds: 200 }] },
      },
    ],
  });
  expect(snapshot.access).toEqual({ active: 1, expired: 1, locked: 0, revoked: 0 });
  expect(snapshot.items).toEqual({ completed: 2, total: 4 });
  expect(snapshot.watch).toEqual({ watchedSeconds: 130, durationSeconds: 300, trackedVideos: 2 });
  expect(snapshot.expiredUnfinished.map(u => u.id)).toEqual(["u1"]);
  expect(snapshot.unitSeries).toEqual([50, 50]);
});
