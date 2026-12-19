import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Authority } from "@/lib/supabase/authority";
import { academyMember } from "@/lib/supabase/membership";
import { isAcademyManager } from "@/modules/academies/roles";
import { groupInputSchema } from "./validation";

/**
 * `code` (bearer API): `forbidden`, `validation`, `not_found`, `stale` (changed since `expectedUpdatedAt`), `in_use`
 * (schedules or student records block the change), `name_taken`, `year_unavailable`, `unavailable`.
 */
type Result = { ok: true; id?: string; updatedAt?: string } | { ok: false; message: string; code?: string };

/** Maps database errors to the web message and a stable code. */
function dbFailure(error: { code?: string; message: string }): Result {
  if (error.code === "23505") return { ok: false, code: "name_taken", message: "An active group in this level already uses this name." };
  if (/cannot change program or be archived/.test(error.message)) return { ok: false, code: "in_use", message: error.message };
  if (error.code === "42501") return { ok: false, code: "forbidden", message: "You do not have permission to change groups." };
  return { ok: false, code: "unavailable", message: error.message };
}

/** The caller's client when they manage the academy (Owner, Head Admin or Admin), else null. */
async function manager(academyId: string, authority?: Authority | null) {
  const actor = await academyMember(academyId, authority);
  return actor && isAcademyManager(actor.role) ? actor.db : null;
}

export async function createGroup(value: unknown, authority?: Authority | null): Promise<Result> {
  const parsed = groupInputSchema.safeParse(value);
  if (!parsed.success) return { ok: false, code: "validation", message: "Check the group fields and try again." };
  const input = parsed.data;
  const db = await manager(input.academyId, authority);
  if (!db) return { ok: false, code: "forbidden", message: "You do not have permission to create groups." };
  const { data: year, error: yearError } = await db.from("academic_years")
    .select("id").eq("academy_id", input.academyId).is("closed_at", null).single();
  if (yearError || !year) return { ok: false, code: "year_unavailable", message: "The active academic year is unavailable." };
  const { data, error } = await db.from("groups").insert({
    academy_id: input.academyId, academic_year_id: year.id,
    name: input.name, level_id: input.levelId, track_id: input.trackId,
    capacity: input.capacity, notes: input.notes,
  }).select("id,updated_at").single();
  if (error) return dbFailure(error);

  return { ok: true, id: data.id, updatedAt: data.updated_at };
}

/**
 * `expectedUpdatedAt` (bearer API): the group's `updated_at` as last read; a group changed since then is `stale` and
 * nothing is written. The web form omits it and keeps its last-write behaviour.
 */
export async function updateGroup(groupId: string, value: unknown, authority?: Authority | null, expectedUpdatedAt?: string): Promise<Result> {
  if (!z.guid().safeParse(groupId).success) return { ok: false, code: "not_found", message: "Invalid group." };
  const parsed = groupInputSchema.safeParse(value);
  if (!parsed.success) return { ok: false, code: "validation", message: "Check the group fields and try again." };
  const input = parsed.data;
  const db = await manager(input.academyId, authority);
  if (!db) return { ok: false, code: "forbidden", message: "You do not have permission to edit groups." };
  let query = db.from("groups").update({
    name: input.name, level_id: input.levelId, track_id: input.trackId,
    capacity: input.capacity, notes: input.notes,
  }).eq("id", groupId).eq("academy_id", input.academyId).is("archived_at", null);
  if (expectedUpdatedAt !== undefined) query = query.eq("updated_at", expectedUpdatedAt);
  const { data, error } = await query.select("id,updated_at").maybeSingle();
  if (error) return dbFailure(error);
  if (!data) {
    if (expectedUpdatedAt === undefined) return { ok: false, code: "not_found", message: "Group not found." };
    const { data: current } = await db.from("groups").select("id").eq("id", groupId).eq("academy_id", input.academyId).is("archived_at", null).maybeSingle();
    return current
      ? { ok: false, code: "stale", message: "Someone changed this group since you opened it. Review it and try again." }
      : { ok: false, code: "not_found", message: "Group not found." };
  }

  return { ok: true, id: data.id, updatedAt: data.updated_at };
}

export async function archiveGroup(academyId: string, groupId: string, authority?: Authority | null): Promise<Result> {
  if (!z.guid().safeParse(academyId).success || !z.guid().safeParse(groupId).success)
    return { ok: false, code: "not_found", message: "Invalid group." };
  const db = await manager(academyId, authority);
  if (!db) return { ok: false, code: "forbidden", message: "You do not have permission to archive groups." };
  const { data, error } = await db.from("groups").update({ archived_at: new Date().toISOString() })
    .eq("id", groupId).eq("academy_id", academyId).is("archived_at", null).select("id").maybeSingle();
  if (error) return dbFailure(error);
  if (!data) return { ok: false, code: "not_found", message: "Group not found." };

  return { ok: true };
}

export async function restoreGroup(academyId: string, groupId: string, authority?: Authority | null): Promise<Result> {
  if (!z.guid().safeParse(academyId).success || !z.guid().safeParse(groupId).success)
    return { ok: false, code: "not_found", message: "Invalid group." };
  const db = await manager(academyId, authority);
  if (!db) return { ok: false, code: "forbidden", message: "You do not have permission to unarchive groups." };
  const { data, error } = await db.from("groups").update({ archived_at: null })
    .eq("id", groupId).eq("academy_id", academyId).not("archived_at", "is", null).select("id").maybeSingle();
  // 23505: the active-name index already holds a group with this name in the same level and track.
  if (error) return dbFailure(error);
  if (!data) return { ok: false, code: "not_found", message: "Group not found." };

  return { ok: true };
}
