import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { archiveGroup, createGroup, restoreGroup, updateGroup } from "./actions.server";
import type { Db } from "@/lib/supabase/authority";
import { academyMember } from "@/lib/supabase/membership";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { isAcademyManager } from "@/modules/academies/roles";

/**
 * The groups part of the bearer `/api/v1` contract (snake_case JSON). Reads only: group management stays a web
 * action for Owners, Head Admins and Admins. Every read runs as the token's user (RLS active) after an
 * active-membership check, is restricted to the academy and its open year, and returns no contact details.
 */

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

/**
 * GET /api/v1/academies/{academyId}/groups?archive=active|archived|all — the open year's groups (unarchived by
 * default) with enrollment, meetings and `updated_at` for edits.
 */
export async function groupsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams = new URLSearchParams()) {
  const archive = params.get("archive") ?? "active";
  if (!["active", "archived", "all"].includes(archive)) return apiError(context, "INVALID_REQUEST");
  const caller = await academyMember(academyId, context.authority);
  if (!caller) return apiError(context, "FORBIDDEN");
  const db = caller.db;
  try {
    const year = await openYear(db, academyId);
    const names = await structure(db, academyId);
    if (!year) return apiJson(context, snakeKeys({ academicYear: null, levels: names.levels, tracks: names.tracks, groups: [], canManage: isAcademyManager(caller.role) }));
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
    return apiJson(context, snakeKeys({
      academicYear: { id: year.id, startYear: year.start_year },
      levels: names.levels,
      tracks: names.tracks,
      groups: groups.map((group) => present(group, names, counts.get(group.id) ?? 0, planned.get(group.id) ?? [])),
      canManage: isAcademyManager(caller.role),
    }));
  } catch {
    return apiError(context, "INTERNAL");
  }
}

/**
 * GET /api/v1/academies/{academyId}/groups/{groupId} — one open-year group with its meetings and active roster
 * (annual record id, name, current student code, participation). No phone numbers.
 */
export async function groupResponse(context: StaffApiContext, academyId: string, groupId: string) {
  if (!z.guid().safeParse(groupId).success) return apiError(context, "NOT_FOUND");
  const caller = await academyMember(academyId, context.authority);
  if (!caller) return apiError(context, "FORBIDDEN");
  const db = caller.db;
  try {
    const year = await openYear(db, academyId);
    if (!year) return apiError(context, "NOT_FOUND");
    const { data: group, error } = await db.from("groups").select(GROUP_COLUMNS).eq("academy_id", academyId)
      .eq("academic_year_id", year.id).eq("id", groupId).maybeSingle();
    if (error) return apiError(context, "INTERNAL");
    if (!group) return apiError(context, "NOT_FOUND");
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
    return apiJson(context, snakeKeys({
      group: present(group, names, records.length, planned.get(groupId) ?? []),
      students: records.map((record) => ({ id: record.id, name: record.full_name, code: codes[record.id] ?? null, participationType: record.participation_type })),
    }));
  } catch {
    return apiError(context, "INTERNAL");
  }
}

const groupBody = z.object({
  name: z.string(), level_id: z.string(), track_id: z.string().nullable().default(null),
  capacity: z.number().int().nullable().default(null), notes: z.string().nullable().default(null),
});
const toInput = (academyId: string, body: z.infer<typeof groupBody>) => ({
  academyId, name: body.name, levelId: body.level_id, trackId: body.track_id, capacity: body.capacity, notes: body.notes,
});

const GROUP_CODES: Record<string, ApiErrorCode> = {
  forbidden: "FORBIDDEN", validation: "INVALID_REQUEST", not_found: "NOT_FOUND", stale: "STALE_RECORD", in_use: "GROUP_IN_USE",
  name_taken: "GROUP_NAME_TAKEN", year_unavailable: "YEAR_CLOSED",
};
function groupResult(context: StaffApiContext, result: Awaited<ReturnType<typeof createGroup>>, status = 200) {
  if (result.ok) return apiJson(context, snakeKeys({ id: result.id ?? null, updatedAt: result.updatedAt ?? null }), status);
  const code = GROUP_CODES[result.code ?? ""];
  return code ? apiError(context, code, { message: result.message }) : apiError(context, "INTERNAL");
}

/**
 * POST /api/v1/academies/{academyId}/groups — create a group in the open year (Owners, Head Admins, Admins; the
 * group's level/track rules and the unique active name are the database's). Not idempotent: a repeat after a lost
 * answer is GROUP_NAME_TAKEN rather than a second group.
 */
export async function createGroupResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = groupBody.safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST");
  return groupResult(context, await createGroup(toInput(academyId, body.data), context.authority), 201);
}

/**
 * PATCH /api/v1/academies/{academyId}/groups/{groupId} — name, grade, track, capacity and notes with
 * `expected_updated_at`; a group changed since then is STALE_RECORD and nothing is written. Grade or track can't
 * change while schedules or student records use the group (GROUP_IN_USE).
 */
export async function updateGroupResponse(context: StaffApiContext, request: Request, academyId: string, groupId: string) {
  const body = groupBody.extend({ expected_updated_at: z.string().min(1) }).safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST");
  return groupResult(context, await updateGroup(groupId, toInput(academyId, body.data), context.authority, body.data.expected_updated_at));
}

/** POST .../groups/{groupId}/archive and /restore. Archiving is refused while schedules or student records use it. */
export async function archiveGroupResponse(context: StaffApiContext, academyId: string, groupId: string, archived: boolean) {
  const result = archived ? await archiveGroup(academyId, groupId, context.authority) : await restoreGroup(academyId, groupId, context.authority);
  return groupResult(context, result);
}
