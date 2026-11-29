import type { Group, Track } from "@/modules/groups";

import type { Schedule, ScheduleSession, ScheduleSlot } from "./queries";
import { isPastOneOff, WEEK_ORDER } from "./time";

export const ALL = "all";

export type ScheduleFilters = {
  search: string;
  /** A level id, or ALL. */
  level: string;
  attendance: typeof ALL | "mandatory" | "optional";
};

export const DEFAULT_FILTERS: ScheduleFilters = { search: "", level: ALL, attendance: ALL };

/** Group, level, and track metadata used to describe audiences, including archived groups. */
export type AudienceLookup = {
  groups: Map<string, Group>;
  tracks: Map<string, Track>;
  levelNames: Record<string, string>;
};

export function buildAudienceLookup(data: { groups: Group[]; tracks: Track[]; levelNames: Record<string, string> }): AudienceLookup {
  return {
    groups: new Map(data.groups.map((group) => [group.id, group])),
    tracks: new Map(data.tracks.map((track) => [track.id, track])),
    levelNames: data.levelNames,
  };
}

type AudienceParts = { group?: string; level?: string; levelId: string | null; track?: string; wholeLevel: boolean };

function audienceParts(schedule: Schedule, lookup: AudienceLookup): AudienceParts {
  const group = schedule.group_id ? lookup.groups.get(schedule.group_id) : undefined;
  const levelId = schedule.audience === "group" ? group?.level_id ?? null : schedule.level_id;
  const trackId = schedule.audience === "group" ? group?.track_id : schedule.track_id;
  return {
    group: schedule.audience === "group" ? group?.name ?? "Unknown group" : undefined,
    level: levelId ? lookup.levelNames[levelId] ?? levelId : undefined,
    levelId,
    track: trackId ? lookup.tracks.get(trackId)?.name : undefined,
    wholeLevel: schedule.audience === "level",
  };
}

/** The level, group, and track names a schedule row shows separately. */
export function audienceDetails(schedule: Schedule, lookup: AudienceLookup) {
  const parts = audienceParts(schedule, lookup);
  return { level: parts.level, group: parts.group, track: parts.track };
}

/** "Sunday A · First Secondary · Science", "First Secondary · Whole level", or "First Secondary · Science". */
export function audienceLabel(schedule: Schedule, lookup: AudienceLookup) {
  const parts = audienceParts(schedule, lookup);
  return [parts.group, parts.level, parts.wholeLevel ? "Whole level" : parts.track].filter(Boolean).join(" · ");
}

export function matchesFilters(schedule: Schedule, lookup: AudienceLookup, filters: ScheduleFilters) {
  const parts = audienceParts(schedule, lookup);
  if (filters.level !== ALL && parts.levelId !== filters.level) return false;
  if (filters.attendance !== ALL && schedule.mandatory !== (filters.attendance === "mandatory")) return false;
  const term = filters.search.trim().toLocaleLowerCase();
  if (!term) return true;
  return [schedule.title, parts.group, parts.level, parts.track]
    .some((text) => text?.toLocaleLowerCase().includes(term));
}

export function isFiltering(filters: ScheduleFilters) {
  return filters.search.trim() !== "" || filters.level !== ALL || filters.attendance !== ALL;
}

export type WeeklyRow = { schedule: Schedule; slots: ScheduleSlot[] };
export type SessionRow = { schedule: Schedule; session: ScheduleSession; sessionCount: number };
export type ScheduleList = {
  /** One row per weekly schedule, its slots in Sunday-first week order. */
  weekly: WeeklyRow[];
  upcoming: SessionRow[];
  past: SessionRow[];
  /** Schedules that passed the filters, counted once each. */
  matched: number;
};

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const weekIndex = (weekday: number) => WEEK_ORDER.indexOf(weekday as (typeof WEEK_ORDER)[number]);
const compareSlots = (a: ScheduleSlot, b: ScheduleSlot) =>
  weekIndex(a.weekday) - weekIndex(b.weekday) || byText(a.starts_at, b.starts_at) || byText(a.ends_at, b.ends_at) || byText(a.id, b.id);

/**
 * One row per weekly schedule, ordered by its first class of the Sunday-first week, and one row
 * per one-off session, upcoming or past. `now` decides which sessions have ended on the Cairo clock.
 */
export function deriveScheduleList(
  schedules: Schedule[],
  slots: ScheduleSlot[],
  sessions: ScheduleSession[],
  lookup: AudienceLookup,
  filters: ScheduleFilters,
  now: Date,
): ScheduleList {
  const visible = schedules.filter((schedule) => matchesFilters(schedule, lookup, filters));
  const slotsBySchedule = new Map<string, ScheduleSlot[]>();
  for (const slot of slots) slotsBySchedule.set(slot.schedule_id, [...(slotsBySchedule.get(slot.schedule_id) ?? []), slot]);

  const sessionsBySchedule = new Map<string, ScheduleSession[]>();
  for (const session of sessions) sessionsBySchedule.set(session.schedule_id, [...(sessionsBySchedule.get(session.schedule_id) ?? []), session]);

  const weekly: WeeklyRow[] = [];
  const upcoming: SessionRow[] = [];
  const past: SessionRow[] = [];
  for (const schedule of visible) {
    if (schedule.kind === "recurring") {
      weekly.push({ schedule, slots: [...(slotsBySchedule.get(schedule.id) ?? [])].sort(compareSlots) });
    } else {
      const own = sessionsBySchedule.get(schedule.id) ?? [];
      for (const session of own) {
        (isPastOneOff(session.occurs_on, session.ends_at, now) ? past : upcoming).push({ schedule, session, sessionCount: own.length });
      }
    }
  }

  const compareWeekly = (a: WeeklyRow, b: WeeklyRow) => {
    // A schedule without slots sorts last.
    if (!a.slots[0] || !b.slots[0]) return Number(!a.slots[0]) - Number(!b.slots[0]) || a.schedule.title.localeCompare(b.schedule.title);
    return compareSlots(a.slots[0], b.slots[0]) || a.schedule.title.localeCompare(b.schedule.title) || byText(a.schedule.id, b.schedule.id);
  };
  const oneOffKey = (row: SessionRow) => `${row.session.occurs_on} ${row.session.starts_at} ${row.session.ends_at}`;
  const compareOneOffs = (a: SessionRow, b: SessionRow) =>
    byText(oneOffKey(a), oneOffKey(b)) || a.schedule.title.localeCompare(b.schedule.title)
    || byText(a.schedule.id, b.schedule.id) || byText(a.session.id, b.session.id);

  return {
    weekly: weekly.sort(compareWeekly),
    upcoming: upcoming.sort(compareOneOffs),
    past: past.sort((a, b) => compareOneOffs(b, a)),
    matched: visible.length,
  };
}

export type LevelSection<T> = {
  /** A level id, or null when the audience's level is unknown. */
  levelId: string | null;
  name: string;
  /** Rows named by their audience inside the level: whole-level and track rows first, then groups by name. */
  entries: { row: T; label: string }[];
};

/**
 * Sections rows by level, in `levelOrder` (the academy's level order), then name. Within a level,
 * whole-level and track rows keep their incoming order ahead of group rows, which sort by group name.
 */
export function groupByLevel<T extends { schedule: Schedule }>(rows: T[], lookup: AudienceLookup, levelOrder: string[]): LevelSection<T>[] {
  const sections = new Map<string | null, LevelSection<T> & { groups: { row: T; label: string }[] }>();
  for (const row of rows) {
    const parts = audienceParts(row.schedule, lookup);
    let section = sections.get(parts.levelId);
    if (!section) sections.set(parts.levelId, section = { levelId: parts.levelId, name: parts.level ?? "Unknown level", entries: [], groups: [] });
    if (row.schedule.audience === "group") section.groups.push({ row, label: parts.group ?? "Unknown group" });
    else section.entries.push({ row, label: parts.wholeLevel ? "Whole level" : parts.track ?? "Track" });
  }
  const rank = (id: string | null) => {
    const index = id === null ? -1 : levelOrder.indexOf(id);
    return index === -1 ? levelOrder.length : index;
  };
  return [...sections.values()]
    .map(({ groups, ...section }) => ({
      ...section,
      entries: [...section.entries, ...groups.sort((a, b) => a.label.localeCompare(b.label))],
    }))
    .sort((a, b) => rank(a.levelId) - rank(b.levelId) || Number(a.levelId === null) - Number(b.levelId === null) || a.name.localeCompare(b.name));
}

export type Occurrence = { schedule: Schedule; startsAt: string; endsAt: string };

/** ISO weekday (1 = Monday … 7 = Sunday) of a "YYYY-MM-DD" date. */
const isoWeekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7;

/** The planned classes of active schedules on a date: weekly slots on its weekday and one-off dates on it, by start. */
export function occurrencesOn(day: string, schedules: Schedule[], slots: ScheduleSlot[], dates: ScheduleSession[]): Occurrence[] {
  const active = new Map(schedules.filter((schedule) => !schedule.archived_at).map((schedule) => [schedule.id, schedule]));
  const weekday = isoWeekday(day);
  const found: Occurrence[] = [];
  for (const slot of slots) {
    const schedule = active.get(slot.schedule_id);
    if (schedule?.kind === "recurring" && slot.weekday === weekday) found.push({ schedule, startsAt: slot.starts_at, endsAt: slot.ends_at });
  }
  for (const date of dates) {
    const schedule = active.get(date.schedule_id);
    if (schedule?.kind === "one_off" && date.occurs_on === day) found.push({ schedule, startsAt: date.starts_at, endsAt: date.ends_at });
  }
  return found.sort((a, b) => byText(a.startsAt, b.startsAt) || byText(a.endsAt, b.endsAt) || a.schedule.title.localeCompare(b.schedule.title));
}

/** Stacks overlapping occurrences: each goes in the first lane free by its start. `lanes` is the row's lane count. */
export function laneLayout(items: Occurrence[]) {
  const ends: string[] = [];
  const placed = items.map((item) => {
    let lane = ends.findIndex((end) => end <= item.startsAt);
    if (lane < 0) lane = ends.length;
    ends[lane] = item.endsAt;
    return { item, lane };
  });
  return { placed, lanes: Math.max(1, ends.length) };
}
