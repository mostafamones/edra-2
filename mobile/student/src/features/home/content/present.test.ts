import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademyAccess } from "../../../api/academies.ts";
import type { ClassItem, ContinueCard, HomeAcademy, StudentHome, TodayItem } from "../../../api/studentHome.ts";
import type { HomeNavigation } from "../seams.ts";
import {
  cardView,
  clampIndex,
  clockTime,
  contentView,
  dayLabel,
  dayOffset,
  decimal,
  heroActionHeight,
  heroHeight,
  heroOf,
  localDate,
  reconciledDetail,
  recordFailures,
  recordRows,
  sectionsFor,
  startIndex,
  todayAccessibilityLabel,
  todayRow,
  upNextView,
} from "./present.ts";

const A = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789a1";
const B = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789b2";
const TZ = "Africa/Cairo";
const EN = "en-US";

const academy = (id: string, name: string, access: AcademyAccess = "active", artwork: string | null = "physics/orbit"): HomeAcademy => ({
  id,
  name,
  bannerArtwork: artwork,
  bannerColor: artwork ? "#2f9e62" : null,
  startYear: 2026,
  access,
  hasStudentCode: true,
  allowed: { learning: access === "active", work: access === "active", records: access !== "no_current_year", id: access !== "no_current_year" },
});

const card = (academyId: string, overrides: Partial<ContinueCard> = {}): ContinueCard => ({
  academyId,
  unit: { id: `${academyId.slice(0, -2)}u1`, name: "Circular motion", artwork: "physics/atom", artworkColor: "#14b8c4" },
  lesson: { id: `${academyId.slice(0, -2)}l1`, title: "Centripetal force" },
  progress: { completed: 3, total: 8 },
  lastActiveAt: null,
  ...overrides,
});

const klass = (academyId: string, startsAt: string, overrides: Partial<ClassItem> = {}): ClassItem => ({
  kind: "class",
  academyId,
  sessionId: null,
  scheduleId: `${academyId.slice(0, -2)}s1`,
  title: "Physics class",
  startsAt,
  endsAt: null,
  location: "Room 3",
  live: false,
  ...overrides,
});

const home = (overrides: Partial<StudentHome> = {}): StudentHome => ({
  academyId: null,
  date: "2026-12-15",
  timeZone: TZ,
  account: { name: "Maya", avatarUrl: null },
  unread: 0,
  academies: [academy(A, "Newton Academy"), academy(B, "Atlas English", "suspended", null)],
  continueLearning: [],
  nextClass: null,
  today: [],
  results: null,
  attendance: null,
  unavailable: [],
  ...overrides,
});

function recorder() {
  const opened: unknown[] = [];
  const navigation: HomeNavigation = {
    openLesson: (target) => opened.push(["lesson", target]),
    openClass: (target) => opened.push(["class", target]),
    openAssignment: (target) => opened.push(["assignment", target]),
    openExam: (target) => opened.push(["exam", target]),
    openResults: (target) => opened.push(["results", target]),
    openAttendance: (target) => opened.push(["attendance", target]),
  };
  return { opened, navigation };
}

test("access shows all sections when active, records alone when suspended, none otherwise", () => {
  assert.deepEqual([...sectionsFor("active")].sort(), ["continueLearning", "records", "today"]);
  assert.deepEqual([...sectionsFor("suspended")], ["records"]);
  assert.equal(sectionsFor("not_started").size, 0);
  assert.equal(sectionsFor("no_current_year").size, 0);
});

test("All academies shows each item only where its academy's access allows", () => {
  const view = contentView(
    home({
      continueLearning: [card(A), card(B)],
      nextClass: klass(B, "2026-12-16T14:30:00Z"),
      today: [klass(A, "2026-12-15T14:30:00Z"), klass(B, "2026-12-15T16:00:00Z")],
      unavailable: [{ section: "results", academyId: A }],
    }),
  );
  assert.deepEqual(view.cards.map((item) => item.academyId), [A]);
  assert.equal(view.nextClass, null, "a suspended academy's class doesn't lead Home");
  assert.deepEqual(view.today.map((item) => item.academyId), [A]);
  assert.ok(view.unavailable.has("results"));
});

test("the hero is Continue learning, else the next class on a new term, else the banner", () => {
  const next = klass(A, "2026-12-16T14:30:00Z");
  assert.deepEqual(heroOf(contentView(home({ continueLearning: [card(A)], nextClass: next }))), { kind: "learning" });
  assert.deepEqual(heroOf(contentView(home({ nextClass: next }))), { kind: "upNext", item: next });
  assert.deepEqual(heroOf(contentView(home())), { kind: "banner" });
  assert.deepEqual(heroOf(contentView(home({ nextClass: next, unavailable: [{ section: "continue_learning", academyId: A }] }))), { kind: "banner" }, "a failed source never reads as a new term");
});

test("a card shows its academy, unit, progress and position, and resumes only through a bound destination", () => {
  const academies = [academy(A, "Newton Academy"), academy(B, "Atlas English", "active", null)];
  const plain = cardView(card(A), academies);
  assert.equal(plain.title, "Circular motion");
  assert.equal(plain.academyName, "Newton Academy");
  assert.equal(plain.progress, "3 of 8 complete");
  assert.equal(plain.artwork, "physics/atom");
  assert.equal(plain.artworkColor, "#14b8c4");
  assert.equal(plain.onResume, undefined, "no dead Continue button");
  assert.equal(plain.accessibilityLabel, "Newton Academy, Circular motion, 3 of 8 complete");

  const { opened, navigation } = recorder();
  const loose = cardView(card(A, { unit: null }), academies, navigation, { index: 1, count: 3 });
  assert.equal(loose.title, "Centripetal force", "a lesson outside any unit is its own card");
  assert.equal(loose.artwork, "physics/orbit", "the academy's banner stands in");
  assert.equal(loose.artworkColor, "#2f9e62");
  assert.equal(loose.accessibilityLabel, "Newton Academy, Centripetal force, 3 of 8 complete, 2 of 3");
  assert.equal(loose.resumeLabel, "Continue Centripetal force");
  loose.onResume?.();
  assert.deepEqual(opened, [["lesson", { academyId: A, lessonId: card(A).lesson.id, title: card(A).lesson.title, unitId: null }]]);

  cardView(card(B), academies, navigation).onResume?.();
  assert.deepEqual(opened[1], ["lesson", { academyId: B, lessonId: card(B).lesson.id, title: card(B).lesson.title, unitId: card(B).unit?.id }]);

  const unart = cardView(card(B, { unit: { id: "u", name: "Essays", artwork: null, artworkColor: "#123456" } }), academies);
  assert.equal(unart.artwork, null, "no unit or academy artwork: the built-in fallback");
  assert.equal(unart.artworkColor, null);
});

test("the hero keeps one height for one- and two-line titles and grows with larger text", () => {
  // 2 x 12 frame + (18 academy + 2 x 32 title) + 16 gap + 32 Continue row.
  assert.equal(heroHeight(1), 154);
  assert.equal(heroHeight(0.82), 154, "smaller text keeps the default card");
  assert.equal(heroHeight(Number.NaN), 154);
  assert.equal(heroHeight(2), 24 + 82 * 2 + 16 + (20 * 2 + 12));
  assert.ok(heroHeight(1.35) > heroHeight(1) && heroHeight(3.1) > heroHeight(2), "Dynamic Type never clips the content");
  assert.ok(Number.isInteger(heroHeight(1.35)));
});

test("the Continue pill has an exact compact height that grows with larger text", () => {
  assert.equal(heroActionHeight(1), 32, "20 label + 12 padding");
  assert.equal(heroActionHeight(0.82), 32);
  assert.equal(heroActionHeight(2), 52);
  assert.ok(Number.isInteger(heroActionHeight(1.35)) && heroActionHeight(1.35) >= 32);
  for (const scale of [1, 1.17, 1.35, 2, 3.1]) {
    assert.equal(heroHeight(scale) - heroActionHeight(scale) - 24 - 16 >= 82 * scale, true, `text fits at ${scale}x`);
  }
});

test("the carousel starts at the selected academy's first card and keeps a valid position", () => {
  const cards = [card(B), card(A), card(A)];
  assert.equal(startIndex(cards, null), 0);
  assert.equal(startIndex(cards, A), 1);
  assert.equal(startIndex(cards, "missing"), 0);
  assert.equal(clampIndex(4, 2), 1);
  assert.equal(clampIndex(-1, 2), 0);
  assert.equal(clampIndex(3, 0), 0);
});

test("times read in the academy time zone, with Today, Tomorrow or the weekday", () => {
  assert.equal(localDate("2026-12-15T22:30:00Z", TZ), "2026-12-16", "past midnight in Cairo");
  assert.equal(dayOffset("2026-12-15T21:59:00Z", "2026-12-15", TZ), 0);
  assert.equal(dayOffset("2026-12-15T22:00:00Z", "2026-12-15", TZ), 1);
  assert.equal(clockTime("2026-12-15T14:30:00Z", TZ, EN), "4:30 PM");
  assert.equal(dayLabel("2026-12-15T14:30:00Z", "2026-12-15", TZ, EN), "Today");
  assert.equal(dayLabel("2026-12-16T14:30:00Z", "2026-12-15", TZ, EN), "Tomorrow");
  assert.equal(dayLabel("2026-12-17T14:30:00Z", "2026-12-15", TZ, EN), "Thursday");
});

test("up next names the day, time and room, and opens the class only when bound", () => {
  const item = klass(A, "2026-12-16T14:30:00Z");
  const view = upNextView(item, home(), null, EN);
  assert.equal(view.when, "Tomorrow · 4:30 PM");
  assert.equal(view.location, "Room 3");
  assert.equal(view.onPress, undefined);
  assert.equal(view.accessibilityLabel, "Up next, Newton Academy, Physics class, Tomorrow · 4:30 PM, Room 3");
  assert.equal(upNextView({ ...item, live: true }, home(), null, EN).when, "Live now");
  const { opened, navigation } = recorder();
  upNextView(item, home(), navigation, EN).onPress?.();
  assert.deepEqual(opened, [["class", { academyId: A, sessionId: null, scheduleId: item.scheduleId, startsAt: item.startsAt }]]);
  const unaddressable = { ...item, scheduleId: null };
  assert.equal(upNextView(unaddressable, home(), navigation, EN).onPress, undefined);
  assert.equal(todayRow(unaddressable, home(), new Date(item.startsAt), navigation, EN).onPress, undefined);
});

test("Today distinguishes two occurrences of the same class schedule", () => {
  const { opened, navigation } = recorder();
  const starts = ["2026-12-15T10:00:00Z", "2026-12-15T14:00:00Z"];
  const rows = starts.map((start) => todayRow(klass(A, start), home(), new Date(starts[0]!), navigation, EN));
  assert.notEqual(rows[0]!.key, rows[1]!.key);
  for (const row of rows) row.onPress?.();
  assert.deepEqual(opened, starts.map((startsAt) => [
    "class", { academyId: A, sessionId: null, scheduleId: klass(A, startsAt).scheduleId, startsAt },
  ]));
});

test("Today rows: rooms, live classes, due and past due, opening and closing exam edges", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const all = home();
  const one = home({ academyId: A });
  const row = (item: TodayItem, scope = all) => todayRow(item, scope, now, null, EN);

  const lesson = row(klass(A, "2026-12-15T14:30:00Z"));
  assert.deepEqual([lesson.icon, lesson.title, lesson.subtitle, lesson.value, lesson.meta], ["school-01", "Physics class", "Newton Academy", "4:30 PM", "Room 3"]);
  assert.equal(row(klass(A, "2026-12-15T14:30:00Z"), one).subtitle, null, "one academy needs no academy name");
  assert.equal(row(klass(A, "2026-12-15T11:30:00Z", { live: true })).meta, "Live now");

  const due = row({ kind: "assignment_due", academyId: A, id: "w1", title: "Worksheet 5", dueAt: "2026-12-15T17:59:00Z" });
  assert.deepEqual([due.icon, due.value, due.meta], ["file-edit", "7:59 PM", "Due"]);
  assert.equal(todayAccessibilityLabel(due), "Worksheet 5, Newton Academy, Due 7:59 PM");
  assert.equal(row({ kind: "assignment_due", academyId: A, id: "w2", title: "Late one", dueAt: "2026-12-15T08:00:00Z" }).meta, "Past due");

  const exam = (phase: "opens" | "closes" | "open", closesAt: string | null = "2026-12-15T13:00:00Z") =>
    row({ kind: "exam", academyId: A, id: `e-${phase}`, title: "Unit 3 exam", phase, opensAt: "2026-12-15T09:00:00Z", closesAt });
  assert.deepEqual([exam("opens").value, exam("opens").meta], ["11:00 AM", "Opens"]);
  assert.deepEqual([exam("closes").value, exam("closes").meta], ["3:00 PM", "Closes"]);
  assert.deepEqual([exam("open", "2026-12-16T15:00:00Z").value, exam("open", "2026-12-16T15:00:00Z").meta], ["Open", "27h left"]);
  assert.deepEqual([exam("open", "2026-12-17T12:00:00Z").value, exam("open", "2026-12-17T12:00:00Z").meta], ["Open", "48h left"]);
  assert.deepEqual([exam("open", "2026-12-17T13:00:00Z").value, exam("open", "2026-12-17T13:00:00Z").meta], ["Open", "3d left"]);
  assert.deepEqual([exam("open", "2026-12-22T12:00:00Z").value, exam("open", "2026-12-22T12:00:00Z").meta], ["Open", "1w left"]);
  assert.equal(exam("open", null).meta, null);
  assert.equal(todayAccessibilityLabel(lesson), "Physics class, Newton Academy, 4:30 PM, Room 3");
});

test("Today rows open their owning academy's destination only when bound", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const items: TodayItem[] = [
    klass(A, "2026-12-15T14:30:00Z", { sessionId: "s-live" }),
    { kind: "assignment_due", academyId: B, id: "w1", title: "Worksheet", dueAt: "2026-12-15T17:00:00Z" },
    { kind: "exam", academyId: A, id: "e1", title: "Exam", phase: "open", opensAt: "2026-12-14T09:00:00Z", closesAt: null },
  ];
  assert.ok(items.every((item) => todayRow(item, home(), now, {}, EN).onPress === undefined));
  const { opened, navigation } = recorder();
  for (const item of items) todayRow(item, home(), now, navigation, EN).onPress?.();
  assert.deepEqual(opened, [
    ["class", { academyId: A, sessionId: "s-live", scheduleId: null }],
    ["assignment", { academyId: B, assignmentId: "w1" }],
    ["exam", { academyId: A, examId: "e1" }],
  ]);
});

test("My records: the latest announced total, attended of finalized, None yet before the first, hidden when absent", () => {
  assert.equal(decimal("17.50"), "17.5");
  assert.equal(decimal("20.00"), "20");
  assert.equal(decimal("8"), "8");
  const results = { count: 3, latest: { academyId: A, kind: "exam" as const, id: "r1", title: "Unit 2", total: "8.00", maxScore: "10.00", publishedAt: "2026-12-10T12:00:00Z" } };
  const empty = new Set<never>();
  assert.deepEqual(
    recordRows({ results, attendance: { attended: 24, total: 26 }, unavailable: empty }, A).map((row) => [row.title, row.subtitle, row.value, row.onPress]),
    [
      ["Results", "Latest score", "8 / 10", undefined],
      ["Attendance", null, "24 of 26", undefined],
    ],
  );
  assert.deepEqual(
    recordRows({ results: { count: 0, latest: null }, attendance: { attended: 0, total: 0 }, unavailable: empty }, A).map((row) => row.value),
    ["None yet", "None yet"],
  );
  assert.deepEqual(recordRows({ results: null, attendance: null, unavailable: empty }, null), []);
  const failed = new Set(["results", "attendance"] as const);
  assert.deepEqual(recordRows({ results, attendance: { attended: 1, total: 1 }, unavailable: failed }, null), [], "a failed source is never shown as a value");
  assert.deepEqual(recordFailures(failed), ["Couldn't load Results.", "Couldn't load Attendance."]);

  const { opened, navigation } = recorder();
  for (const row of recordRows({ results, attendance: { attended: 1, total: 2 }, unavailable: empty }, null, navigation)) row.onPress?.();
  for (const row of recordRows({ results, attendance: { attended: 0, total: 0 }, unavailable: empty }, A, navigation)) row.onPress?.();
  assert.deepEqual(opened, [
    ["results", { academyId: null }],
    ["attendance", { academyId: null }],
    ["results", { academyId: A }],
    ["attendance", { academyId: A }],
  ]);
});

test("a feed-only restriction applies immediately and a changed year drops the old record", () => {
  const detail = { academy: { id: A, name: "Newton", icon: null, slug: null }, startYear: 2026, access: "active" as const,
    record: { fullName: "Maya", levelName: "One", trackName: null, groupName: null, participationType: "in_person" as const } };
  const suspended = reconciledDetail(detail, academy(A, "Newton", "suspended"));
  assert.equal(suspended.access, "suspended");
  assert.equal(reconciledDetail(suspended, academy(A, "Newton")).access, "suspended");
  assert.equal(reconciledDetail(detail, { ...academy(A, "Newton"), startYear: 2027 }).record, null);
  assert.equal(reconciledDetail(detail, academy(A, "Newton", "no_current_year")).record, null);
});
