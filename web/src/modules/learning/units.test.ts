import { describe, expect, it } from "vitest";

import { ARTWORK_IDS } from "@/lib/artwork/schema";
import type { Curriculum, CurriculumLesson } from "@/modules/content/server";

import { artworkIndex, buildLibrary, buildUnit, lessonState, mergeCurriculum } from "./units";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const UNIT = id(100), ANGULAR = id(101), CENTRIPETAL = id(102), OTHER = id(103);
const ART = ARTWORK_IDS[0], LESSON_ART = ARTWORK_IDS[1];
const unitPath = { id: UNIT, name: "Circular motion" };

type Access = "locked" | "active" | "expired" | "revoked";
function published(n: number, path: { id: string; name: string }[], access: Access, progress?: { completed: number; total: number; watched?: number }, blocker: unknown = null): CurriculumLesson {
  return {
    id: id(n), title: `Lesson ${n}`, path, publishedAt: "2026-12-01T10:00:00Z", upcoming: null,
    access: { status: access, expiresAt: access === "locked" ? null : "2026-12-20T10:00:00Z", grantId: access === "locked" ? null : id(900 + n) },
    progress: progress && { completed: progress.completed, total: progress.total, items: [{ itemId: id(800 + n), completed: progress.completed > 0, watchedSeconds: progress.watched ?? 0 }] },
    blocker: blocker as never,
  };
}
const upcoming = (n: number, path: { id: string; name: string }[]): CurriculumLesson => ({ id: id(n), title: `Lesson ${n}`, path, upcoming: { scheduledFor: "2026-12-30T08:00:00Z" } });

const lessons: CurriculumLesson[] = [
  published(1, [unitPath, { id: ANGULAR, name: "Angular motion" }], "active", { completed: 2, total: 2 }),
  published(2, [unitPath, { id: CENTRIPETAL, name: "Centripetal motion" }], "active", { completed: 1, total: 3, watched: 40 }),
  published(3, [unitPath, { id: CENTRIPETAL, name: "Centripetal motion" }], "active", { completed: 0, total: 2 }, { lessonId: id(2), title: "Lesson 2" }),
  published(4, [unitPath, { id: CENTRIPETAL, name: "Centripetal motion" }], "locked", { completed: 0, total: 2 }),
  upcoming(5, [unitPath]),
  published(6, [], "expired", { completed: 2, total: 2 }),
  published(7, [{ id: OTHER, name: "Sound waves" }], "revoked", { completed: 0, total: 1 }),
];
const page = (part: CurriculumLesson[], extra: Partial<Curriculum> = {}): Curriculum =>
  ({ lessons: part, total: lessons.length, hasMore: false, resume: null, spotlight: null, ...extra });
const curriculum = mergeCurriculum([
  page(lessons.slice(0, 3), { resume: { id: id(2), at: "2026-12-10T10:00:00Z", expand: [UNIT, CENTRIPETAL] }, spotlight: { upcoming: true, at: "2026-12-30T08:00:00Z", expand: [] } }),
  page(lessons.slice(3), { resume: { id: id(2), at: "2026-12-10T10:00:00Z", expand: [] }, spotlight: { upcoming: true, at: "2026-12-30T08:00:00Z", expand: [UNIT] } }),
], false);
it("counts overlapping offset pages only once and signals an incomplete read", () => {
  const result = mergeCurriculum([page(lessons.slice(0, 3)), page(lessons.slice(2))], false);
  expect(result.lessons).toEqual(lessons);
  expect(result.truncated).toBe(true);
});
const art = artworkIndex({
  academy: { artwork: ART, color: null },
  sections: [{ id: UNIT, artwork: ART, color: "#123456" }, { id: OTHER, artwork: "retired/piece", color: null }],
  lessons: [{ id: id(2), artwork: LESSON_ART, color: null }],
});

describe("lessonState", () => {
  it("puts access before order and progress", () => {
    expect(lessons.map((lesson) => lessonState(lesson))).toEqual([
      { state: "completed", lockReason: null }, { state: "resume", lockReason: null }, { state: "locked", lockReason: "lesson_order" },
      { state: "locked", lockReason: "access" }, { state: "upcoming", lockReason: null }, { state: "expired", lockReason: null },
      { state: "revoked", lockReason: null },
    ]);
  });

  it("starts an untouched lesson and never completes an empty one", () => {
    expect(lessonState(published(8, [], "active", { completed: 0, total: 2 })).state).toBe("start");
    expect(lessonState(published(9, [], "active", { completed: 0, total: 0 })).state).toBe("start");
    expect(lessonState(published(10, [], "active")).state).toBe("start");
  });
});

describe("buildLibrary", () => {
  it("lists units and root lessons in authored order with unit progress", () => {
    const entries = buildLibrary(curriculum, art);
    expect(entries.map((entry) => [entry.kind, entry.id])).toEqual([["unit", UNIT], ["lesson", id(6)], ["unit", OTHER]]);
    expect(entries[0]).toEqual({ kind: "unit", id: UNIT, title: "Circular motion", artwork: { id: ART, color: "#123456" },
      lessons: { completed: 1, total: 4, upcoming: 1 }, continueLessonId: id(2) });
    expect(entries[2]).toMatchObject({ artwork: null, lessons: { completed: 0, total: 1, upcoming: 0 }, continueLessonId: null });
    expect(entries[1]).toMatchObject({ state: "expired", access: { status: "expired" }, progress: { completed: 2, total: 2 }, artwork: null });
  });
});

describe("buildUnit", () => {
  it("nests sections in tree order with per-section progress and lesson rows", () => {
    const unit = buildUnit(curriculum, art, UNIT)!;
    expect(unit.unit.lessons).toEqual({ completed: 1, total: 4, upcoming: 1 });
    expect(unit.children.map((node) => [node.kind, node.id])).toEqual([["section", ANGULAR], ["section", CENTRIPETAL], ["lesson", id(5)]]);
    const [angular, centripetal] = unit.children as Extract<typeof unit.children[number], { kind: "section" }>[];
    expect(angular.lessons).toEqual({ completed: 1, total: 1, upcoming: 0 });
    expect(centripetal.lessons).toEqual({ completed: 0, total: 3, upcoming: 0 });
    expect(centripetal.children.map((node) => node.kind === "lesson" && [node.state, node.continue])).toEqual([["resume", true], ["locked", false], ["locked", false]]);
  });

  it("inherits the nearest section artwork unless the lesson has its own", () => {
    const unit = buildUnit(curriculum, art, UNIT)!;
    const rows = (unit.children[1] as { children: { artwork: unknown }[] }).children;
    expect(rows[0].artwork).toEqual({ id: LESSON_ART, color: null });
    expect(rows[1].artwork).toEqual({ id: ART, color: "#123456" });
  });

  it("names the visible order blocker, or hides one the student cannot see", () => {
    const unit = buildUnit(curriculum, art, UNIT)!;
    const rows = (unit.children[1] as { children: { blocker: unknown; lockReason: unknown }[] }).children;
    expect(rows[1]).toMatchObject({ lockReason: "lesson_order", blocker: { lessonId: id(2), title: "Lesson 2" } });
    expect(rows[2]).toMatchObject({ lockReason: "access", blocker: null });
    const hidden = mergeCurriculum([page([published(11, [unitPath], "active", undefined, {})])], false);
    expect((buildUnit(hidden, art, UNIT)!.children[0] as { blocker: unknown }).blocker).toEqual({ lessonId: null, title: null });
  });

  it("keeps upcoming rows to their title and schedule", () => {
    const row = buildUnit(curriculum, art, UNIT)!.children[2];
    expect(row).toEqual({ kind: "lesson", id: id(5), title: "Lesson 5", state: "upcoming", lockReason: null, blocker: null, access: null,
      progress: null, publishedAt: null, scheduledFor: "2026-12-30T08:00:00Z", artwork: { id: ART, color: "#123456" }, continue: false });
  });

  it("expands the Continue and spotlight paths below the unit", () => {
    expect(buildUnit(curriculum, art, UNIT)!.expand).toEqual([CENTRIPETAL]);
  });

  it("answers null for a root lesson, a section that is not a unit or an unknown id", () => {
    expect(buildUnit(curriculum, art, id(6))).toBeNull();
    expect(buildUnit(curriculum, art, CENTRIPETAL)).toBeNull();
    expect(buildUnit(curriculum, art, id(999))).toBeNull();
  });
});

describe("artworkIndex", () => {
  it("drops ids missing from the catalog", () => {
    expect(art.sections.has(OTHER)).toBe(false);
    expect(artworkIndex(null)).toEqual({ academy: null, sections: new Map(), lessons: new Map() });
  });
});
