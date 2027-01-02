import "@tanstack/react-start/server-only";

import type { Authority } from "@/lib/supabase/authority";
import { academyMember } from "@/lib/supabase/membership";
import { startableOfferingSchedules } from "@/modules/academies/structure";
import { fetchAllPages } from "@/lib/supabase/paginate";
import type { Database } from "@/lib/supabase/database.types";
import { canArchiveSchedule, canEditSchedule } from "./permissions";
import { ACADEMY_TIME_ZONE, academyNow } from "./time";

/**
 * Server-only schedule reads for the external API. Reads run as the caller (RLS active) after an
 * active-membership check. Pass `authority` for token-authenticated requests.
 */

type Enums = Database["public"]["Enums"];

export const MAX_SCHEDULE_PAGE = 100;
export const DEFAULT_SCHEDULE_PAGE = 50;
export const MAX_SCHEDULE_SEARCH = 100;

export type StartableSchedule = {
  id: string;
  title: string;
  kind: Enums["schedule_kind"];
  audience: Enums["schedule_audience"];
  mandatory: boolean;
  location: string | null;
  groupId: string | null;
  groupName: string | null;
  levelId: string | null;
  levelName: string | null;
  trackId: string | null;
  trackName: string | null;
  /** Weekly slots of a recurring schedule, academy-local "HH:mm:ss" times; ISO weekday 1 = Monday. */
  slots: { weekday: number; startsAt: string; endsAt: string }[];
  /** Dated meetings of a one-off schedule, academy-local dates and times. */
  meetings: { occursOn: string; startsAt: string; endsAt: string }[];
  /** Staff names for single occurrences (academy-local date); an occurrence without one shows the schedule title. */
  occurrenceNames: { occursOn: string; name: string }[];
  /** Planned for the academy's current day. A grouping hint only: any listed schedule can start. */
  meetsToday: boolean;
  /** The schedule's live session; starting opens it instead of creating another. */
  liveSessionId: string | null;
  /** Whether the caller may start it now. A hint for the UI; the start command re-checks. */
  canStart: boolean;
  /** When it was archived; archived schedules are listed only with `archive=archived|all` and never start. */
  archivedAt: string | null;
  /** The caller may edit it (managers: any active schedule; instructors: active one-offs). Hint only; writes re-check. */
  canEdit: boolean;
  /** The caller may archive it (managers: any active schedule; instructors: one-offs they created). Hint only. */
  canArchive: boolean;
};

export type StartableSchedulePage = {
  timeZone: string;
  /** The academy's current calendar day, "YYYY-MM-DD". */
  today: string;
  /** The open academic year, or null when none is open (then nothing can start). */
  academicYear: { id: string; startYear: number } | null;
  schedules: StartableSchedule[];
  /** Pass back as `offset` for the next page; null on the last page. */
  nextOffset: number | null;
};

export type ScheduleArchiveFilter = "active" | "archived" | "all";
export const SCHEDULE_ARCHIVE_FILTERS = ["active", "archived", "all"] as const satisfies readonly ScheduleArchiveFilter[];
export type ScheduleQuery = {
  academyId: string;
  search?: string | null;
  limit?: number | null;
  offset?: number | null;
  archive?: ScheduleArchiveFilter | null;
  /** When false (e.g. global search), skips fetching slots, dated meetings, and occurrence names. */
  includeDetails?: boolean;
};
export type ScheduleReadResult<T> = { ok: true; data: T } | { ok: false; status: 400 | 403 | 500 };

/** Escapes LIKE wildcards so search text matches literally. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** ISO weekday (1 = Monday … 7 = Sunday) of a "YYYY-MM-DD" calendar date. */
const isoWeekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;

/**
 * Active schedules of the open academic year that staff can start a session from, ordered by title,
 * with their planned slots or meetings. Off-day and future-dated schedules are included: planned
 * times never restrict starting. Archived schedules are excluded.
 */
export async function listStartableSchedules(query: ScheduleQuery, authority?: Authority | null, now = new Date()): Promise<ScheduleReadResult<StartableSchedulePage>> {
  const limit = query.limit ?? DEFAULT_SCHEDULE_PAGE;
  const offset = query.offset ?? 0;
  const search = query.search?.trim() ?? "";
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SCHEDULE_PAGE || !Number.isInteger(offset) || offset < 0
    || search.length > MAX_SCHEDULE_SEARCH) {
    return { ok: false, status: 400 };
  }
  const caller = await academyMember(query.academyId, authority);
  if (!caller) return { ok: false, status: 403 };
  const db = caller.db;
  const today = academyNow(now).slice(0, 10);
  const empty = { timeZone: ACADEMY_TIME_ZONE, today, academicYear: null, schedules: [], nextOffset: null };
  try {
    const year = await db.from("academic_years").select("id,start_year")
      .eq("academy_id", query.academyId).is("closed_at", null).maybeSingle();
    if (year.error) return { ok: false, status: 500 };
    if (!year.data) return { ok: true, data: empty };

    const archive = query.archive ?? "active";
    let schedulesQuery = startableOfferingSchedules(query.academyId, db).select("id,title,kind,audience,group_id,level_id,track_id,mandatory,location,archived_at,created_by")
      .eq("academy_id", query.academyId).eq("academic_year_id", year.data.id);
    if (archive === "active") schedulesQuery = schedulesQuery.is("archived_at", null);
    else if (archive === "archived") schedulesQuery = schedulesQuery.not("archived_at", "is", null);
    if (search) schedulesQuery = schedulesQuery.ilike("title", likePattern(search));
    // One extra row tells whether another page exists.
    const listed = await schedulesQuery.order("title").order("id").range(offset, offset + limit);
    if (listed.error) return { ok: false, status: 500 };
    const rows = listed.data.slice(0, limit);
    if (rows.length === 0) {
      return {
        ok: true,
        data: { ...empty, academicYear: { id: year.data.id, startYear: year.data.start_year }, schedules: [], nextOffset: null },
      };
    }
    const ids = rows.map((row) => row.id);
    const groupIds = [...new Set(rows.flatMap((row) => (row.group_id ? [row.group_id] : [])))];
    const includeDetails = query.includeDetails !== false;

    const [slots, meetings, names, groups, live, levels, tracks] = await Promise.all([
      includeDetails
        ? fetchAllPages<{ id: string; schedule_id: string; weekday: number; starts_at: string; ends_at: string }>((from, to) =>
            db.from("schedule_slots").select("id,schedule_id,weekday,starts_at,ends_at").eq("academy_id", query.academyId)
              .in("schedule_id", ids).order("weekday").order("starts_at").order("id").range(from, to))
        : Promise.resolve([]),
      includeDetails
        ? fetchAllPages<{ id: string; schedule_id: string; occurs_on: string; starts_at: string; ends_at: string }>((from, to) =>
            db.from("schedule_sessions").select("id,schedule_id,occurs_on,starts_at,ends_at").eq("academy_id", query.academyId)
              .in("schedule_id", ids).order("occurs_on").order("starts_at").order("id").range(from, to))
        : Promise.resolve([]),
      includeDetails
        ? fetchAllPages<{ schedule_id: string; occurs_on: string; name: string }>((from, to) =>
            db.from("schedule_occurrence_names").select("schedule_id,occurs_on,name").eq("academy_id", query.academyId)
              .in("schedule_id", ids).order("schedule_id").order("occurs_on").range(from, to))
        : Promise.resolve([]),
      groupIds.length
        ? db.from("groups").select("id,name,level_id,track_id").eq("academy_id", query.academyId).in("id", groupIds)
        : Promise.resolve({ data: [], error: null }),
      // Live and not yet past its automatic close (reads report an expired session as ended).
      db.from("sessions").select("id,schedule_id").eq("academy_id", query.academyId).in("schedule_id", ids)
        .eq("state", "live").is("archived_at", null).gt("auto_end_at", now.toISOString()),
      // Fetch tiny academy-wide level/track lookup tables in parallel to eliminate a trailing serial network wave.
      db.from("global_levels").select("id,name"),
      db.from("academy_tracks").select("id,name").eq("academy_id", query.academyId),
    ]);
    if (groups.error || live.error || levels.error || tracks.error) return { ok: false, status: 500 };
    const groupById = new Map((groups.data ?? []).map((group) => [group.id, group]));

    // A group schedule's level and track come from its group.
    const placement = rows.map((row) => {
      const group = row.group_id ? groupById.get(row.group_id) : undefined;
      return row.audience === "group"
        ? { levelId: group?.level_id ?? null, trackId: group?.track_id ?? null }
        : { levelId: row.level_id, trackId: row.track_id };
    });
    const levelNames = new Map((levels.data ?? []).map((level) => [level.id, level.name]));
    const trackNames = new Map((tracks.data ?? []).map((track) => [track.id, track.name]));
    const liveBySchedule = new Map((live.data ?? []).map((session) => [session.schedule_id, session.id]));
    const weekday = isoWeekday(today);

    return {
      ok: true,
      data: {
        ...empty,
        academicYear: { id: year.data.id, startYear: year.data.start_year },
        schedules: rows.map((row, index) => {
          const { levelId, trackId } = placement[index];
          const own = slots.filter((slot) => slot.schedule_id === row.id).map((slot) => ({ weekday: slot.weekday, startsAt: slot.starts_at, endsAt: slot.ends_at }));
          const dated = meetings.filter((meeting) => meeting.schedule_id === row.id)
            .map((meeting) => ({ occursOn: meeting.occurs_on, startsAt: meeting.starts_at, endsAt: meeting.ends_at }));
          return {
            id: row.id,
            title: row.title,
            kind: row.kind,
            audience: row.audience,
            mandatory: row.mandatory,
            location: row.location,
            groupId: row.group_id,
            groupName: row.group_id ? groupById.get(row.group_id)?.name ?? null : null,
            levelId,
            levelName: levelId ? levelNames.get(levelId) ?? null : null,
            trackId,
            trackName: trackId ? trackNames.get(trackId) ?? null : null,
            slots: own,
            meetings: dated,
            occurrenceNames: names.filter((item) => item.schedule_id === row.id).map((item) => ({ occursOn: item.occurs_on, name: item.name })),
            meetsToday: own.some((slot) => slot.weekday === weekday) || dated.some((meeting) => meeting.occursOn === today),
            liveSessionId: liveBySchedule.get(row.id) ?? null,
            // Every active staff role may start any active schedule of the open year.
            canStart: !row.archived_at,
            archivedAt: row.archived_at ?? null,
            canEdit: canEditSchedule(caller.role, row),
            canArchive: canArchiveSchedule(caller.role, row, caller.userId),
          };
        }),
        nextOffset: listed.data.length > limit ? offset + limit : null,
      },
    };
  } catch {
    return { ok: false, status: 500 };
  }
}
