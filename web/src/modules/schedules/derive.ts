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

export type AudienceGroup<T> = { id: string; name: string; track?: string; rows: T[] };
export type LevelSection<T> = {
  /** A level id, or null when the audience's level is unknown. */
  levelId: string | null;
  name: string;
  /** Whole-level and track-wide rows, with the track (if any) to show beside each. */
  direct: { row: T; track?: string }[];
  groups: AudienceGroup<T>[];
};

/**
 * Nests rows under their level, then under their group; whole-level and track rows sit directly
 * under the level. Levels follow `levelOrder` (the academy's level order), then name; groups sort
 * by name; rows keep their incoming order.
 */
export function groupByLevel<T extends { schedule: Schedule }>(rows: T[], lookup: AudienceLookup, levelOrder: string[]): LevelSection<T>[] {
  const sections = new Map<string | null, LevelSection<T>>();
  for (const row of rows) {
    const parts = audienceParts(row.schedule, lookup);
    let section = sections.get(parts.levelId);
    if (!section) {
      section = { levelId: parts.levelId, name: parts.level ?? "Unknown level", direct: [], groups: [] };
      sections.set(parts.levelId, section);
    }
    if (row.schedule.audience !== "group") {
      section.direct.push({ row, track: parts.wholeLevel ? undefined : parts.track });
      continue;
    }
    const id = row.schedule.group_id ?? "";
    let group = section.groups.find((entry) => entry.id === id);
    if (!group) section.groups.push(group = { id, name: parts.group ?? "Unknown group", track: parts.track, rows: [] });
    group.rows.push(row);
  }
  const rank = (id: string | null) => {
    const index = id === null ? -1 : levelOrder.indexOf(id);
    return index === -1 ? levelOrder.length : index;
  };
  return [...sections.values()]
    .map((section) => ({ ...section, groups: section.groups.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => rank(a.levelId) - rank(b.levelId) || Number(a.levelId === null) - Number(b.levelId === null) || a.name.localeCompare(b.name));
}
