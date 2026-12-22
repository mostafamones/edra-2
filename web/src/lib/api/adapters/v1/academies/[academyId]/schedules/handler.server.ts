import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { archiveScheduleResponse, createScheduleResponse, nameOccurrenceResponse, schedulesResponse, updateScheduleResponse } from "@/modules/schedules/v1";

const METHODS = "GET, POST, OPTIONS";
const ONE = "PATCH, OPTIONS";
const ARCHIVE = "POST, OPTIONS";
const OCCURRENCE = "PATCH, OPTIONS";

/** GET /api/v1/academies/{academyId}/schedules?q=&limit=&offset=&archive= — schedules of the open year. */
export async function GET(request: Request, { params }: { params: Promise<{ academyId: string }> }) {
  const { academyId } = await params;
  return withStaffApi(request, METHODS, "read", (context) => schedulesResponse(context, academyId, new URL(request.url).searchParams));
}

/** POST /api/v1/academies/{academyId}/schedules — create a schedule. */
export async function POST(request: Request, { params }: { params: Promise<{ academyId: string }> }) {
  const { academyId } = await params;
  return withStaffApi(request, METHODS, "write", (context) => createScheduleResponse(context, request, academyId));
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}

/** PATCH /api/v1/academies/{academyId}/schedules/{scheduleId} — edit a schedule. */
export async function PATCH_ONE(request: Request, params: { academyId: string; scheduleId: string }) {
  return withStaffApi(request, ONE, "write", (context) => updateScheduleResponse(context, request, params.academyId, params.scheduleId));
}
export const OPTIONS_ONE = (request: Request) => preflight(request, ONE);

/** POST /api/v1/academies/{academyId}/schedules/{scheduleId}/archive — archive a schedule. */
export async function ARCHIVE_ONE(request: Request, params: { academyId: string; scheduleId: string }) {
  return withStaffApi(request, ARCHIVE, "write", (context) => archiveScheduleResponse(context, params.academyId, params.scheduleId));
}
export const OPTIONS_ARCHIVE = (request: Request) => preflight(request, ARCHIVE);

/** PATCH /api/v1/academies/{academyId}/schedules/{scheduleId}/occurrences/{date} — name one occurrence. */
export async function PATCH_OCCURRENCE(request: Request, params: { academyId: string; scheduleId: string; date: string }) {
  return withStaffApi(request, OCCURRENCE, "write", (context) => nameOccurrenceResponse(context, request, params.academyId, params.scheduleId, params.date));
}
export const OPTIONS_OCCURRENCE = (request: Request) => preflight(request, OCCURRENCE);
