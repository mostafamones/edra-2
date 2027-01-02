import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Authority, Db } from "@/lib/supabase/authority";
import { academyMember } from "@/lib/supabase/membership";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { isAcademyManager } from "@/modules/academies/roles";

/**
 * Group reads shared by the bearer API and the MCP connection. Every read runs as the caller (RLS active) after an
 * active-membership check, is restricted to the academy and its open year, and returns no contact details.
 */

export type GroupArchiveFilter = "active" | "archived" | "all";
type Read<T> = { ok: true; data: T } | { ok: false; status: 400 | 403 | 404 | 500 };
type Names = Awaited<ReturnType<typeof structure>>;
export type GroupView = ReturnType<typeof present>;
export type GroupList = {
  academicYear: { id: string; startYear: number } | null; levels: Names["levels"]; tracks: Names["tracks"]; groups: GroupView[]; canManage: boolean;
};
export type GroupDetail = { group: GroupView; students: { id: string; name: string; code: string | null; participationType: string }[] };

type Meeting = { scheduleId: string; scheduleTitle: string; weekday: number | null; occursOn: string | null; startsAt: string; endsAt: string };
type GroupRow = { id: string; name: string; level_id: string; track_id: string | null; capacity: number | null; notes: string | null; archived_at: string | null; updated_at: string };

async function openYear(db: Db, academyId: string) {
  const { data, error } = await db.from("academic_years").select("id,start_year").eq("academy_id", academyId).is("closed_at", null).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function structure(db: Db, academyId: string) {
  const [levels, tracks, names] = await Promise.all([
    db.from("academy_levels").select("level_id,sort_order").eq("academy_id", academyId).order("sort_order"),
    db.from("academy_tracks").select("id,level_id,name,sort_order").eq("academy_id", academyId).order("sort_order"),
    db.from("global_levels").select("id,name"),
  ]);
  for (const result of [levels, tracks, names]) if (result.error) throw new Error(result.error.message);
  const levelNames = new Map((names.data ?? []).map((row) => [row.id, row.name]));
  return {
    levels: (levels.data ?? []).map((row) => ({ id: row.level_id, name: levelNames.get(row.level_id) ?? row.level_id, sortOrder: row.sort_order })),
    tracks: (tracks.data ?? []).map((row) => ({ id: row.id, levelId: row.level_id, name: row.name })),
  };
}

/** Planned weekly slots and dated meetings of the active group-audience schedules of the given groups. */
async function meetings(db: Db, academyId: string, yearId: string, groupIds: string[]) {
  const byGroup = new Map<string, Meeting[]>();
  if (!groupIds.length) return byGroup;
  const schedules = await fetchAllPages<{ id: string; title: string; group_id: string | null }>((from, to) =>
    db.from("schedules").select("id,title,group_id").eq("academy_id", academyId).eq("academic_year_id", yearId)
      .in("group_id", groupIds).is("archived_at", null).order("title").order("id").range(from, to));
  const ids = schedules.map((row) => row.id);
  if (!ids.length) return byGroup;
  const [slots, dated] = await Promise.all([
    fetchAllPages<{ schedule_id: string; weekday: number; starts_at: string; ends_at: string }>((from, to) =>
      db.from("schedule_slots").select("schedule_id,weekday,starts_at,ends_at").eq("academy_id", academyId).in("schedule_id", ids)
        .order("weekday").order("starts_at").order("id").range(from, to)),
    fetchAllPages<{ schedule_id: string; occurs_on: string; starts_at: string; ends_at: string }>((from, to) =>
      db.from("schedule_sessions").select("schedule_id,occurs_on,starts_at,ends_at").eq("academy_id", academyId).in("schedule_id", ids)
        .order("occurs_on").order("starts_at").order("id").range(from, to)),
  ]);
  const schedule = new Map(schedules.map((row) => [row.id, row]));
  const add = (scheduleId: string, meeting: Omit<Meeting, "scheduleId" | "scheduleTitle">) => {
    const row = schedule.get(scheduleId);
    if (!row?.group_id) return;
    const list = byGroup.get(row.group_id) ?? byGroup.set(row.group_id, []).get(row.group_id)!;
    list.push({ scheduleId, scheduleTitle: row.title, ...meeting });
  };
  for (const slot of slots) add(slot.schedule_id, { weekday: slot.weekday, occursOn: null, startsAt: slot.starts_at, endsAt: slot.ends_at });
  for (const meeting of dated) add(meeting.schedule_id, { weekday: null, occursOn: meeting.occurs_on, startsAt: meeting.starts_at, endsAt: meeting.ends_at });
  return byGroup;
}

const GROUP_COLUMNS = "id,name,level_id,track_id,capacity,notes,archived_at,updated_at";

function present(group: GroupRow, names: Awaited<ReturnType<typeof structure>>, active: number, planned: Meeting[]) {
  return {
    id: group.id, name: group.name,
    levelId: group.level_id, levelName: names.levels.find((level) => level.id === group.level_id)?.name ?? group.level_id,
    trackId: group.track_id, trackName: group.track_id ? names.tracks.find((track) => track.id === group.track_id)?.name ?? null : null,
    capacity: group.capacity, activeStudents: active, meetings: planned,
    notes: group.notes, archivedAt: group.archived_at,
    /** Send back as `expected_updated_at` when editing. */
    updatedAt: group.updated_at,
  };
}

/** The open year's groups (unarchived by default) with enrollment, meetings and `updatedAt` for edits. */
export async function listGroupsAs(authority: Authority | null | undefined, academyId: string, archive: string = "active"): Promise<Read<GroupList>> {
  if (!["active", "archived", "all"].includes(archive)) return { ok: false, status: 400 };
  const caller = await academyMember(academyId, authority);
  if (!caller) return { ok: false, status: 403 };
  const db = caller.db;
  try {
    const year = await openYear(db, academyId);
    const names = await structure(db, academyId);
    if (!year) return { ok: true, data: { academicYear: null, levels: names.levels, tracks: names.tracks, groups: [], canManage: isAcademyManager(caller.role) } };
    const groups = await fetchAllPages<GroupRow>((from, to) => {
      const base = db.from("groups").select(GROUP_COLUMNS).eq("academy_id", academyId).eq("academic_year_id", year.id);
      const filtered = archive === "active" ? base.is("archived_at", null) : archive === "archived" ? base.not("archived_at", "is", null) : base;
      return filtered.order("name").order("id").range(from, to);
    });
    const ids = groups.map((group) => group.id);
    const [records, planned] = await Promise.all([
      ids.length ? fetchAllPages<{ id: string; primary_group_id: string | null }>((from, to) =>
        db.from("annual_student_records").select("id,primary_group_id").eq("academy_id", academyId).eq("academic_year_id", year.id)
          .in("primary_group_id", ids).is("archived_at", null).order("id").range(from, to)) : Promise.resolve([]),
      meetings(db, academyId, year.id, ids),
    ]);
    const counts = new Map<string, number>();
    for (const record of records) if (record.primary_group_id) counts.set(record.primary_group_id, (counts.get(record.primary_group_id) ?? 0) + 1);
    return { ok: true, data: {
      academicYear: { id: year.id, startYear: year.start_year },
      levels: names.levels,
      tracks: names.tracks,
      groups: groups.map((group) => present(group, names, counts.get(group.id) ?? 0, planned.get(group.id) ?? [])),
      canManage: isAcademyManager(caller.role),
    } };
  } catch {
    return { ok: false, status: 500 };
  }
}

/** One open-year group with its meetings and active roster (annual record id, name, current student code, participation). */
export async function getGroupAs(authority: Authority | null | undefined, academyId: string, groupId: string): Promise<Read<GroupDetail>> {
  if (!z.guid().safeParse(groupId).success) return { ok: false, status: 404 };
  const caller = await academyMember(academyId, authority);
  if (!caller) return { ok: false, status: 403 };
  const db = caller.db;
  try {
    const year = await openYear(db, academyId);
    if (!year) return { ok: false, status: 404 };
    const { data: group, error } = await db.from("groups").select(GROUP_COLUMNS).eq("academy_id", academyId)
      .eq("academic_year_id", year.id).eq("id", groupId).maybeSingle();
    if (error) return { ok: false, status: 500 };
    if (!group) return { ok: false, status: 404 };
    const [names, records, planned] = await Promise.all([
      structure(db, academyId),
      fetchAllPages<{ id: string; full_name: string; participation_type: string }>((from, to) =>
        db.from("annual_student_records").select("id,full_name,participation_type").eq("academy_id", academyId)
          .eq("academic_year_id", year.id).eq("primary_group_id", groupId).is("archived_at", null)
          .order("full_name").order("id").range(from, to)),
      meetings(db, academyId, year.id, [groupId]),
    ]);
    let codes: Record<string, string> = {};
    if (records.length) {
      const result = await db.rpc("get_student_codes", { p_academy_id: academyId, p_record_ids: records.map((record) => record.id) });
      // Codes are optional (the academy may not use them); a failed read leaves them out rather than failing the roster.
      if (!result.error) codes = z.record(z.string(), z.string()).catch({}).parse(result.data);
    }
    return { ok: true, data: {
      group: present(group, names, records.length, planned.get(groupId) ?? []),
      students: records.map((record) => ({ id: record.id, name: record.full_name, code: codes[record.id] ?? null, participationType: record.participation_type })),
    } };
  } catch {
    return { ok: false, status: 500 };
  }
}
