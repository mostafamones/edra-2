import { describe, expect, it } from "vitest";

import { academyInstant } from "@/lib/academy-time";
import type { CurriculumLesson } from "@/modules/content/server";

import { allowedAreas, attendanceSummary, classItems, continueLearning, nextClass, resultsSummary, todayItems } from "./project";

const access = (status: "active" | "locked" | "expired" | "revoked" = "active") => ({ status, expiresAt: null, grantId: null });
const lesson = (id: string, unit: string | null, completed: number, total: number, extra: Record<string, unknown> = {}): CurriculumLesson => ({
  id, title: `Lesson ${id}`, path: unit ? [{ id: unit, name: `Unit ${unit}` }] : [], publishedAt: "2026-12-01T00:00:00Z",
  access: access(), blocker: null, upcoming: null,
  progress: { completed, total, items: Array.from({ length: total }, (_, index) => ({ itemId: `${id}-${index}`, completed: index < completed })) }, ...extra,
}) as CurriculumLesson;
const ids = { u1: "11111111-1111-4111-8111-111111111111", u2: "22222222-2222-4222-8222-222222222222", u3: "33333333-3333-4333-8333-333333333333" };

describe("allowedAreas", () => {
  it("keeps the ID and records during suspension and before the start, and closes learning and work", () => {
    expect(allowedAreas("active", true)).toEqual({ learning: true, work: true, records: true, id: true });
    expect(allowedAreas("suspended", true)).toEqual({ learning: false, work: false, records: true, id: true });
    expect(allowedAreas("not_started", true)).toEqual({ learning: false, work: false, records: true, id: true });
    expect(allowedAreas("no_current_year", false)).toEqual({ learning: false, work: false, records: false, id: false });
  });
});

describe("continueLearning", () => {
  it("groups by unit, sums progress, prefers the resume lesson and skips unstarted or finished units", () => {
    const cards = continueLearning([{
      academyId: "a",
      units: [{ id: ids.u1, name: "Forces", artwork: "physics/orbit", artworkColor: null }],
      curriculum: {
        resume: { id: "l2", at: "2026-12-14T10:00:00Z", expand: [] },
        lessons: [
          lesson("l1", ids.u1, 1, 1), lesson("l2", ids.u1, 1, 3), lesson("l3", ids.u1, 0, 2),
          lesson("l4", ids.u2, 0, 2), // not started
          lesson("l5", ids.u3, 2, 2), // finished
          { id: "up", title: "Soon", path: [{ id: ids.u1, name: "Forces" }], upcoming: { scheduledFor: "2027-01-01T00:00:00Z" } },
        ],
      },
    }]);
    expect(cards).toEqual([{
      academyId: "a", unit: { id: ids.u1, name: "Forces", artwork: "physics/orbit", artworkColor: null },
      lesson: { id: "l2", title: "Lesson l2" }, progress: { completed: 2, total: 6 }, lastActiveAt: "2026-12-14T10:00:00Z",
    }]);
  });

  it("falls back to the first openable lesson, skipping blocked and inactive ones, and orders recent activity first", () => {
    const cards = continueLearning([
      { academyId: "a", units: null, curriculum: { resume: null, lessons: [
        lesson("b1", ids.u1, 1, 2, { blocker: { lessonId: "x", title: "Earlier" } }), lesson("b2", ids.u1, 0, 1, { access: access("expired") }), lesson("b3", ids.u1, 0, 1),
        lesson("root", null, 1, 2),
      ] } },
      { academyId: "b", units: [], curriculum: { resume: { id: "c1", at: "2026-12-15T08:00:00Z", expand: [] }, lessons: [lesson("c1", ids.u2, 1, 4)] } },
    ]);
    expect(cards.map((card) => [card.academyId, card.lesson.id, card.unit?.name ?? null])).toEqual([["b", "c1", "Unit " + ids.u2], ["a", "b3", "Unit " + ids.u1], ["a", "root", null]]);
    expect(cards[1].unit).toEqual({ id: ids.u1, name: "Unit " + ids.u1, artwork: null, artworkColor: null });
  });

  it("returns nothing for a new term without progress", () => {
    expect(continueLearning([{ academyId: "a", units: [], curriculum: { resume: null, lessons: [lesson("n", ids.u1, 0, 3)] } }])).toEqual([]);
  });
});

describe("today", () => {
  const today = "2026-12-15";
  const classes = classItems("a", {
    sessions: [{ id: "s1", title: "Live class", startedAt: "2026-12-15T15:00:00Z", endsAt: "2026-12-15T16:30:00Z", live: true, location: "Room 1" }],
    planned: [
      { scheduleId: "p1", title: "Evening", day: "2026-12-15", startsAt: "19:00:00", endsAt: "20:00:00", location: "Room 2" },
      { scheduleId: "p1", title: "Evening", day: "2026-12-16", startsAt: "19:00:00", endsAt: "20:00:00", location: "Room 2" },
    ],
  }, academyInstant);

  it("converts planned Cairo wall times and keeps today's classes, deadlines and exam edges", () => {
    expect(classes[1]).toMatchObject({ scheduleId: "p1", sessionId: null, startsAt: "2026-12-15T17:00:00.000Z", endsAt: "2026-12-15T18:00:00.000Z", live: false });
    const items = todayItems(today, [{ academyId: "a", classes, dates: {
      assignments: [{ id: "w1", title: "Due today", dueAt: "2026-12-15T21:59:00Z" }, { id: "w2", title: "Due tomorrow", dueAt: "2026-12-16T10:00:00Z" }],
      exams: [
        { id: "e1", title: "Opens", opensAt: "2026-12-15T08:00:00Z", closesAt: "2026-12-20T08:00:00Z" },
        { id: "e2", title: "Closes", opensAt: "2026-12-10T08:00:00Z", closesAt: "2026-12-15T12:00:00Z" },
        { id: "e3", title: "Spans", opensAt: "2026-12-10T08:00:00Z", closesAt: "2026-12-18T08:00:00Z" },
        { id: "old", title: "No deadline", opensAt: "2026-12-14T18:00:00Z", closesAt: null },
        { id: "e4", title: "Later", opensAt: "2026-12-17T08:00:00Z", closesAt: "2026-12-18T08:00:00Z" },
      ],
    } }]);
    expect(items.map((item) => item.kind === "exam" ? `${item.id}:${item.phase}` : item.kind === "class" ? `class:${item.title}` : item.id))
      .toEqual(["e3:open", "e1:opens", "e2:closes", "class:Live class", "class:Evening", "w1"]);
  });

  it("compares instants across offsets and includes a class starting exactly now", () => {
    const earlier = { ...classes[1]!, startsAt: "2026-12-15T12:59:59.999+03:00" };
    const current = { ...classes[1]!, startsAt: "2026-12-15T10:00:00+00:00" };
    expect(nextClass([earlier, current], new Date("2026-12-15T10:00:00.000Z"))).toBe(current);
    expect(todayItems(today, [{ academyId: "a", classes: [current, earlier], dates: null }])).toEqual([earlier, current]);
  });

  it("leads with the live class, otherwise the next one", () => {
    expect(nextClass(classes, new Date("2026-12-15T15:30:00Z"))?.sessionId).toBe("s1");
    expect(nextClass(classes.slice(1), new Date("2026-12-15T18:30:00Z"))?.startsAt).toBe("2026-12-16T17:00:00.000Z");
    expect(nextClass([], new Date())).toBeNull();
  });
});

describe("records", () => {
  it("summarizes announced results with zero and null before the first", () => {
    expect(resultsSummary([{ academyId: "a", items: [] }])).toEqual({ count: 0, latest: null });
    const item = (id: string, publishedAt: string) => ({ kind: "exam" as const, id, title: id, total: "8", maxScore: "10", feedback: "private?", publishedAt, correctedAt: null });
    const summary = resultsSummary([{ academyId: "a", items: [item("old", "2026-12-01T01:00:00+02:00")] }, { academyId: "b", items: [item("new", "2026-12-01T00:00:00Z")] }]);
    expect(summary).toEqual({ count: 2, latest: { academyId: "b", kind: "exam", id: "new", title: "new", total: "8", maxScore: "10", publishedAt: "2026-12-01T00:00:00Z", correctedAt: null } });
  });

  it("counts attended as present and late", () => {
    const row = (status: "present" | "late" | "absent" | "excused", startedAt: string) => ({ sessionId: startedAt, title: "C", startedAt, status, mandatory: true, origin: "expected" as const });
    expect(attendanceSummary([{ items: [] }])).toEqual({ attended: 0, total: 0, counts: { present: 0, late: 0, absent: 0, excused: 0 }, lastClassAt: null });
    expect(attendanceSummary([{ items: [row("present", "2026-12-01"), row("late", "2026-12-03")] }, { items: [row("absent", "2026-12-03T01:00:00+02:00")] }]))
      .toEqual({ attended: 2, total: 3, counts: { present: 1, late: 1, absent: 1, excused: 0 }, lastClassAt: "2026-12-03" });
  });
});
