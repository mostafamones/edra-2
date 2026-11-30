import { describe, expect, it } from "vitest";

import type { Group } from "@/modules/groups";
import { allGroupsScheduled, audienceLabel, buildAudienceLookup, clockTime, DEFAULT_FILTERS, deriveScheduleList, dragRange, laneLayout, occurrencesOn, type ScheduleFilters } from "./derive";
import type { Schedule, ScheduleSession, ScheduleSlot } from "./queries";

const ACADEMY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const YEAR = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const SCIENCE = "55555555-5555-4555-8555-555555555555";

const group = (id: string, name: string, levelId: string, trackId: string | null, archived = false): Group => ({
  id, academy_id: ACADEMY, academic_year_id: YEAR, level_id: levelId, track_id: trackId, name,
  capacity: null, notes: null, archived_at: archived ? "2030-09-01T00:00:00Z" : null,
});

const lookup = buildAudienceLookup({
  groups: [group("g-active", "Sunday A", "secondary-1", SCIENCE), group("g-archived", "Old Group", "secondary-2", null, true)],
  tracks: [{ id: SCIENCE, level_id: "secondary-1", name: "Science", sort_order: 1 }],
  levelNames: { "secondary-1": "First Secondary", "secondary-2": "Second Secondary" },
});

const schedule = (id: string, change: Partial<Schedule>): Schedule => ({
  id, academy_id: ACADEMY, academic_year_id: YEAR, title: id, kind: "recurring", audience: "level",
  group_id: null, level_id: "secondary-1", track_id: null, mandatory: true, location: null,
  archived_at: null, created_by: "u", ...change,
});
const slot = (id: string, scheduleId: string, weekday: number, startsAt: string, endsAt: string): ScheduleSlot => ({
  id, academy_id: ACADEMY, academic_year_id: YEAR, schedule_id: scheduleId, weekday, starts_at: `${startsAt}:00`, ends_at: `${endsAt}:00`,
});

const session = (id: string, scheduleId: string, occursOn: string, startsAt: string, endsAt: string): ScheduleSession => ({
  id, academy_id: ACADEMY, academic_year_id: YEAR, schedule_id: scheduleId, occurs_on: occursOn, starts_at: `${startsAt}:00`, ends_at: `${endsAt}:00`,
});

const schedules = [
  schedule("Math", { audience: "group", group_id: "g-active", level_id: null }),
  schedule("Physics", { audience: "program", track_id: SCIENCE, mandatory: false }),
  schedule("Algebra", { level_id: "secondary-2" }),
  schedule("Revision", { kind: "one_off", level_id: "secondary-2" }),
  schedule("Mock exam", { kind: "one_off" }),
  schedule("Early review", { kind: "one_off" }),
  schedule("Late review", { kind: "one_off" }),
];
const sessions = [
  session("o1", "Revision", "2030-10-10", "16:00", "17:00"),
  session("o2", "Mock exam", "2030-10-03", "09:00", "11:00"),
  session("o3", "Early review", "2030-09-20", "09:00", "10:00"),
  session("o4", "Late review", "2030-09-25", "09:00", "10:00"),
  session("o5", "Revision", "2030-09-10", "09:00", "10:00"),
];
const slots = [
  slot("s1", "Math", 1, "16:00", "17:00"),
  slot("s2", "Math", 6, "16:00", "17:00"),
  slot("s3", "Physics", 6, "16:00", "16:45"),
  slot("s4", "Algebra", 6, "09:00", "10:00"),
  slot("s5", "Algebra", 5, "09:00", "10:00"),
  slot("s6", "Physics", 7, "18:00", "19:00"),
];
// 2030-10-01 12:00 in Cairo.
const NOW = new Date("2030-10-01T10:00:00Z");
const derive = (filters: Partial<ScheduleFilters> = {}) =>
  deriveScheduleList(schedules, slots, sessions, lookup, { ...DEFAULT_FILTERS, ...filters }, NOW);

describe("schedule list derivation", () => {
  it("gives each weekly schedule one row, ordered by its first class of the Sunday-first week", () => {
    const list = derive();
    expect(list.weekly.map((row) => row.schedule.id)).toEqual(["Physics", "Math", "Algebra"]);
    expect(list.weekly.find((row) => row.schedule.id === "Physics")!.slots.map((slot) => slot.id)).toEqual(["s6", "s3"]);
    expect(list.weekly.find((row) => row.schedule.id === "Algebra")!.slots.map((slot) => slot.id)).toEqual(["s5", "s4"]);
  });

  it("sorts a weekly schedule without slots last", () => {
    const list = deriveScheduleList([schedule("Empty", {}), schedules[2]], slots, [], lookup, DEFAULT_FILTERS, NOW);
    expect(list.weekly.map((row) => row.schedule.id)).toEqual(["Algebra", "Empty"]);
  });

  it("gives each one-off session its own row, upcoming by date and past newest first", () => {
    const list = derive();
    expect(list.upcoming.map((row) => row.schedule.title)).toEqual(["Mock exam", "Revision"]);
    expect(list.past.map((row) => row.session.id)).toEqual(["o4", "o3", "o5"]);
    expect(list.upcoming.find((row) => row.schedule.title === "Revision")?.sessionCount).toBe(2);
  });

  it("searches schedule, group, level, and track names", () => {
    expect(derive({ search: "sunday" }).matched).toBe(1);
    expect(derive({ search: "SCIENCE" }).matched).toBe(2); // Physics and the group in the Science track
    expect(derive({ search: "second secondary" }).matched).toBe(2);
    expect(derive({ search: "revision" }).upcoming.map((row) => row.schedule.title)).toEqual(["Revision"]);
    expect(derive({ search: "nothing" }).matched).toBe(0);
  });

  it("combines level and attendance filters, using a group's level", () => {
    expect(derive({ level: "secondary-1" }).weekly.map((row) => row.schedule.title).sort()).toEqual(["Math", "Physics"]);
    expect(derive({ level: "secondary-1", attendance: "optional" }).matched).toBe(1);
    expect(derive({ level: "secondary-2", attendance: "optional" }).matched).toBe(0);
    expect(derive({ attendance: "mandatory", search: "review" }).past).toHaveLength(2);
  });

  it("labels each audience shape, including archived groups", () => {
    expect(audienceLabel(schedules[0], lookup)).toBe("Sunday A · First Secondary · Science");
    expect(audienceLabel(schedules[1], lookup)).toBe("First Secondary · Science");
    expect(audienceLabel(schedules[2], lookup)).toBe("Second Secondary");
    const archivedGroup = schedule("Old", { audience: "group", group_id: "g-archived", level_id: null, archived_at: "2030-09-02T00:00:00Z" });
    expect(audienceLabel(archivedGroup, lookup)).toBe("Old Group · Second Secondary");
    expect(deriveScheduleList([archivedGroup], [slot("s9", "Old", 2, "10:00", "11:00")], [], lookup, { ...DEFAULT_FILTERS, search: "old group" }, NOW).matched).toBe(1);
  });

  it("projects a date's weekly slots and one-off dates, skipping archived schedules", () => {
    // 2030-10-05 is a Saturday (ISO 6).
    const archived = schedule("Gone", { archived_at: "2030-09-01T00:00:00Z" });
    const extra = [...slots, slot("s7", "Gone", 6, "08:00", "09:00")];
    const onSaturday = occurrencesOn("2030-10-05", [...schedules, archived], extra, [...sessions, session("o6", "Mock exam", "2030-10-05", "15:00", "16:00")]);
    expect(onSaturday.map((item) => [item.schedule.id, item.startsAt])).toEqual([
      ["Algebra", "09:00:00"], ["Mock exam", "15:00:00"], ["Physics", "16:00:00"], ["Math", "16:00:00"],
    ]);
    expect(laneLayout(onSaturday).placed.map(({ lane }) => lane)).toEqual([0, 0, 0, 1]);
    expect(laneLayout(onSaturday).lanes).toBe(2);
  });

  it("snaps a calendar drag to quarter hours in either direction", () => {
    expect(dragRange(16 * 60 + 8, 17 * 60 + 38)).toEqual({ start: 16 * 60 + 15, end: 17 * 60 + 45 });
    expect(dragRange(17 * 60 + 38, 16 * 60 + 8)).toEqual({ start: 16 * 60 + 15, end: 17 * 60 + 45 });
    expect(dragRange(600, 605)).toBeNull();
    expect(dragRange(-30, 24 * 60 + 20)).toEqual({ start: 0, end: 23 * 60 + 45 });
    expect(clockTime(16 * 60 + 5)).toBe("16:05");
  });

  it("knows when every active group has its own weekly schedule", () => {
    const groups = [group("a", "A", "secondary-1", null), group("b", "B", "secondary-1", null), group("old", "Old", "secondary-1", null, true)];
    const weekly = (id: string) => schedule(`w-${id}`, { audience: "group", group_id: id, level_id: null });
    expect(allGroupsScheduled(groups, [weekly("a"), weekly("b")])).toBe(true);
    expect(allGroupsScheduled(groups, [weekly("a")])).toBe(false);
    expect(allGroupsScheduled(groups, [weekly("a"), { ...weekly("b"), kind: "one_off" }])).toBe(false);
    expect(allGroupsScheduled(groups, [weekly("a"), { ...weekly("b"), archived_at: "2030-09-01T00:00:00Z" }])).toBe(false);
    expect(allGroupsScheduled([], [])).toBe(false);
  });
});
