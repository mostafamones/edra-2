import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys } from "@/lib/api/http";
import { archiveSchedule, createSchedule, nameOccurrence, updateSchedule } from "./actions.server";
import { listStartableSchedules, MAX_SCHEDULE_PAGE, MAX_SCHEDULE_SEARCH, SCHEDULE_ARCHIVE_FILTERS, type ScheduleArchiveFilter } from "./data";

/** The schedules part of the external `/api/v1` contract (snake_case JSON). */

const intParam = (value: string | null) => (value === null ? null : /^\d{1,6}$/.test(value) ? Number(value) : Number.NaN);

/** GET /api/v1/academies/{academyId}/schedules?q=&limit=&offset=&archive= */
export async function schedulesResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  const search = params.get("q");
  const limit = intParam(params.get("limit"));
  const offset = intParam(params.get("offset"));
  const archive = params.get("archive");
  if ((archive !== null && !(SCHEDULE_ARCHIVE_FILTERS as readonly string[]).includes(archive)) || !z.guid().safeParse(academyId).success || (search !== null && search.length > MAX_SCHEDULE_SEARCH)
    || (limit !== null && !(limit >= 1 && limit <= MAX_SCHEDULE_PAGE)) || (offset !== null && !(offset >= 0))) {
    return apiError(context, "INVALID_REQUEST");
  }
  const result = await listStartableSchedules({ academyId, search, limit, offset, archive: archive as ScheduleArchiveFilter | null }, context.authority);
  if (!result.ok) return apiError(context, result.status === 400 ? "INVALID_REQUEST" : result.status === 403 ? "FORBIDDEN" : "INTERNAL");
  return apiJson(context, snakeKeys(result.data));
}

const slotBody = z.object({ weekday: z.number().int(), starts_at: z.string(), ends_at: z.string() });
const meetingBody = z.object({ date: z.string(), starts_at: z.string(), ends_at: z.string() });
/** The bearer body (snake_case) of a schedule create or edit; rules are the shared `scheduleInputSchema`. */
const scheduleBody = z.object({
  title: z.string(), kind: z.enum(["recurring", "one_off"]), audience: z.enum(["group", "level", "program"]),
  group_id: z.string().nullable().default(null), level_id: z.string().nullable().default(null), track_id: z.string().nullable().default(null),
  mandatory: z.boolean(), location: z.string().nullable().default(null),
  slots: z.array(slotBody).default([]), meetings: z.array(meetingBody).default([]),
});

const toInput = (academyId: string, body: z.infer<typeof scheduleBody>) => ({
  academyId, title: body.title, kind: body.kind, audience: body.audience, groupId: body.group_id, levelId: body.level_id, trackId: body.track_id,
  mandatory: body.mandatory, location: body.location,
  slots: body.slots.map((slot) => ({ weekday: slot.weekday, startsAt: slot.starts_at, endsAt: slot.ends_at })),
  sessions: body.meetings.map((meeting) => ({ date: meeting.date, startsAt: meeting.starts_at, endsAt: meeting.ends_at })),
});

/** Command failures carry the web form's message; permission and lookup failures get their own codes. */
function commandFailure(context: StaffApiContext, message: string) {
  if (/permission/i.test(message)) return apiError(context, "NOT_PERMITTED", { message });
  if (/not found|Invalid schedule/i.test(message)) return apiError(context, "NOT_FOUND");
  return apiError(context, "INVALID_REQUEST", { message });
}

async function body(request: Request) {
  const value = await readJson(request);
  return scheduleBody.safeParse(value);
}

/**
 * POST /api/v1/academies/{academyId}/schedules — create through the web command (`createSchedule`): managers
 * create both kinds, instructors one-offs only; one-off dates must fall in the open year. Not idempotent: after an
 * unanswered create, reload the list before trying again.
 */
export async function createScheduleResponse(context: StaffApiContext, request: Request, academyId: string) {
  if (!z.guid().safeParse(academyId).success) return apiError(context, "NOT_FOUND");
  const parsed = await body(request);
  if (!parsed.success) return apiError(context, "INVALID_REQUEST");
  const result = await createSchedule(toInput(academyId, parsed.data), context.authority);
  return result.ok ? apiJson(context, { id: result.id ?? null }, 201) : commandFailure(context, result.message);
}

/** PATCH /api/v1/academies/{academyId}/schedules/{scheduleId} — the full schedule, through `updateSchedule`. */
export async function updateScheduleResponse(context: StaffApiContext, request: Request, academyId: string, scheduleId: string) {
  if (!z.guid().safeParse(academyId).success || !z.guid().safeParse(scheduleId).success) return apiError(context, "NOT_FOUND");
  const parsed = await body(request);
  if (!parsed.success) return apiError(context, "INVALID_REQUEST");
  const result = await updateSchedule(scheduleId, toInput(academyId, parsed.data), context.authority);
  return result.ok ? apiJson(context, { id: scheduleId }) : commandFailure(context, result.message);
}

/** POST /api/v1/academies/{academyId}/schedules/{scheduleId}/archive — through `archiveSchedule`; repeating it is a 400. */
export async function archiveScheduleResponse(context: StaffApiContext, academyId: string, scheduleId: string) {
  const result = await archiveSchedule(academyId, scheduleId, context.authority);
  return result.ok ? apiJson(context, { id: scheduleId }) : commandFailure(context, result.message);
}

const occurrenceBody = z.object({ name: z.string() });

/**
 * PATCH /api/v1/academies/{academyId}/schedules/{scheduleId}/occurrences/{date} — names one occurrence of the
 * schedule on an academy-local day, through `nameOccurrence` (managers: any active schedule; instructors: active
 * one-offs). An empty name, or the schedule title itself, clears it. Idempotent: repeating it changes nothing.
 */
export async function nameOccurrenceResponse(context: StaffApiContext, request: Request, academyId: string, scheduleId: string, date: string) {
  if (!z.guid().safeParse(academyId).success || !z.guid().safeParse(scheduleId).success) return apiError(context, "NOT_FOUND");
  if (!z.iso.date().safeParse(date).success) return apiError(context, "INVALID_REQUEST");
  const parsed = occurrenceBody.safeParse(await readJson(request));
  if (!parsed.success) return apiError(context, "INVALID_REQUEST");
  const result = await nameOccurrence({ academyId, scheduleId, occursOn: date, name: parsed.data.name }, context.authority);
  if (!result.ok) return commandFailure(context, result.message);
  const name = parsed.data.name.trim();
  return apiJson(context, { schedule_id: scheduleId, occurs_on: date, name: name || null });
}
