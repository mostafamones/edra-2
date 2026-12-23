import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Authority, Db } from "@/lib/supabase/authority";
import { academyMember } from "@/lib/supabase/membership";
import type { Database } from "@/lib/supabase/database.types";
import { canArchiveSchedule, canCreateSchedule, canEditSchedule } from "./permissions";
import { scheduleInputSchema, withinYear, type ScheduleInput } from "./validation";

type Functions = Database["public"]["Functions"];

/**
 * Supabase's generator types every RPC argument as non-null, but these functions accept NULL for
 * the fields that do not apply to a schedule's kind or audience and validate them in the database.
 */
function rpcArgs<Name extends "create_schedule" | "update_schedule">(args: { [K in keyof Functions[Name]["Args"]]: Functions[Name]["Args"][K] | null }) {
  return args as Functions[Name]["Args"];
}

type Result = { ok: true; id?: string } | { ok: false; message: string };

const invalid = (error: z.ZodError): Result => ({ ok: false, message: error.issues[0]?.message ?? "Check the schedule fields." });

/** The active academic year, and whether every one-off session date falls inside it. */
async function activeYear(db: Db, input: ScheduleInput) {
  const { data: year } = await db.from("academic_years").select("id,starts_on,ends_on")
    .eq("academy_id", input.academyId).is("closed_at", null).maybeSingle();
  if (!year?.starts_on || !year.ends_on) return { error: "The active academic year is unavailable." } as const;
  const bounds = { starts_on: year.starts_on, ends_on: year.ends_on };
  if (input.sessions.some((session) => !withinYear(session.date, bounds)))
    return { error: "Choose a date within the active academic year." } as const;
  return { id: year.id } as const;
}

const timing = (input: ScheduleInput) => ({
  p_title: input.title, p_audience: input.audience,
  p_group_id: input.groupId, p_level_id: input.levelId, p_track_id: input.trackId,
  p_mandatory: input.mandatory, p_location: input.location,
  p_slots: input.slots, p_sessions: input.sessions,
});

/** `authority`: the bearer API's caller; omitted for the cookie web action. */
export async function createSchedule(value: unknown, authority?: Authority | null): Promise<Result> {
  const parsed = scheduleInputSchema.safeParse(value);
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  const actor = await academyMember(input.academyId, authority);
  if (!actor || !canCreateSchedule(actor.role, input.kind))
    return { ok: false, message: "You do not have permission to create this schedule." };
  const year = await activeYear(actor.db, input);
  if (year.error) return { ok: false, message: year.error };
  const { data, error } = await actor.db.rpc("create_schedule", rpcArgs<"create_schedule">({
    p_academy_id: input.academyId, p_academic_year_id: year.id, p_kind: input.kind, ...timing(input),
  }));
  if (error) return { ok: false, message: error.message };

  return { ok: true, id: data };
}

export async function updateSchedule(scheduleId: string, value: unknown, authority?: Authority | null): Promise<Result> {
  if (!z.guid().safeParse(scheduleId).success) return { ok: false, message: "Invalid schedule." };
  const parsed = scheduleInputSchema.safeParse(value);
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  const actor = await academyMember(input.academyId, authority);
  if (!actor) return { ok: false, message: "You do not have permission to edit this schedule." };
  const { data: existing } = await actor.db.from("schedules").select("kind,archived_at")
    .eq("id", scheduleId).eq("academy_id", input.academyId).maybeSingle();
  if (!existing) return { ok: false, message: "Schedule not found." };
  if (existing.archived_at) return { ok: false, message: "Archived schedules cannot be edited." };
  if (existing.kind !== input.kind) return { ok: false, message: "A schedule's type cannot be changed." };
  if (!canEditSchedule(actor.role, existing)) return { ok: false, message: "You do not have permission to edit this schedule." };
  const year = await activeYear(actor.db, input);
  if (year.error) return { ok: false, message: year.error };
  const { data, error } = await actor.db.rpc("update_schedule", rpcArgs<"update_schedule">({
    p_schedule_id: scheduleId, p_academy_id: input.academyId, ...timing(input),
  }));
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: "Schedule not found." };

  return { ok: true };
}

export async function archiveSchedule(academyId: string, scheduleId: string, authority?: Authority | null): Promise<Result> {
  if (!z.guid().safeParse(academyId).success || !z.guid().safeParse(scheduleId).success)
    return { ok: false, message: "Invalid schedule." };
  const actor = await academyMember(academyId, authority);
  if (!actor) return { ok: false, message: "You do not have permission to archive this schedule." };
  const { data: schedule } = await actor.db.from("schedules").select("kind,archived_at,created_by")
    .eq("id", scheduleId).eq("academy_id", academyId).maybeSingle();
  if (!schedule) return { ok: false, message: "Schedule not found." };
  if (schedule.archived_at) return { ok: false, message: "This schedule is already archived." };
  if (!canArchiveSchedule(actor.role, schedule, actor.userId))
    return { ok: false, message: "You do not have permission to archive this schedule." };
  const { data, error } = await actor.db.from("schedules").update({ archived_at: new Date().toISOString() })
    .eq("id", scheduleId).eq("academy_id", academyId).is("archived_at", null).select("id").maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: "Schedule not found." };

  return { ok: true };
}

const occurrenceNameSchema = z.object({
  academyId: z.guid(), scheduleId: z.guid(), occursOn: z.iso.date(),
  // An empty name clears it; the occurrence then shows the schedule title again.
  name: z.string().trim().max(120, "Use 120 characters or fewer."),
});

/** Names one occurrence of a schedule (planned, live or ended). Same authority as editing the schedule. `authority`: the bearer API's caller; omitted for the cookie web action. */
export async function nameOccurrence(value: unknown, authority?: Authority | null): Promise<Result> {
  const parsed = occurrenceNameSchema.safeParse(value);
  if (!parsed.success) return invalid(parsed.error);
  const { academyId, scheduleId, occursOn, name } = parsed.data;
  const actor = await academyMember(academyId, authority);
  if (!actor) return { ok: false, message: "You do not have permission to name this session." };
  const { data: schedule } = await actor.db.from("schedules").select("kind,archived_at,academic_year_id")
    .eq("id", scheduleId).eq("academy_id", academyId).maybeSingle();
  if (!schedule) return { ok: false, message: "Schedule not found." };
  if (!canEditSchedule(actor.role, schedule)) return { ok: false, message: "You do not have permission to name this session." };
  const names = actor.db.from("schedule_occurrence_names");
  const { error } = name
    ? await names.upsert({ academy_id: academyId, academic_year_id: schedule.academic_year_id, schedule_id: scheduleId, occurs_on: occursOn, name },
      { onConflict: "schedule_id,occurs_on" })
    : await names.delete().eq("academy_id", academyId).eq("schedule_id", scheduleId).eq("occurs_on", occursOn);
  if (error) return { ok: false, message: error.message };

  return { ok: true };
}
