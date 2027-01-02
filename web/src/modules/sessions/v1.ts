import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { decodeCursor, MAX_PAGE_SIZE } from "./cursor";
import { getSessionSummary, listLiveSessions, listSessionHistory, readSessionHistoryQuery, sessionAcademy } from "./data";
import { archiveSession, restoreSession } from "./actions.server";
import { runStartSession } from "./start";
import type { SessionDetail, SessionErrorCode } from "./types";

/** The sessions part of the external `/api/v1` contract (snake_case JSON). */

const statusCode = (status: 400 | 401 | 403 | 404 | 500) =>
  status === 400 ? "INVALID_REQUEST" : status === 401 ? "UNAUTHENTICATED" : status === 403 ? "FORBIDDEN" : status === 404 ? "NOT_FOUND" : "INTERNAL";

export const readStatusError = (context: StaffApiContext, status: 400 | 401 | 403 | 404 | 500) => apiError(context, statusCode(status));

/** GET /api/v1/academies/{academyId}/sessions?state=live&cursor=&limit= */
export async function liveSessionsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  const state = params.get("state");
  const cursor = params.get("cursor");
  const limitText = params.get("limit");
  const limit = limitText === null ? null : Number(limitText);
  if (!z.guid().safeParse(academyId).success || (state !== null && state !== "live" && state !== "ended")
    || (cursor !== null && !decodeCursor(cursor))
    || (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE))) {
    return apiError(context, "INVALID_REQUEST");
  }
  if (state === "ended") {
    // Session history: ended and auto-closed sessions, newest first; `q`, inclusive academy-day `from`/`to`, `archive`.
    const query = readSessionHistoryQuery(params);
    if (!query) return apiError(context, "INVALID_REQUEST");
    const history = await listSessionHistory({ ...query, academyId, cursor, limit }, context.authority);
    if (!history.ok) return readStatusError(context, history.status);
    return apiJson(context, snakeKeys(history.data));
  }
  const result = await listLiveSessions({ academyId, cursor, limit }, context.authority);
  if (!result.ok) return readStatusError(context, result.status);
  return apiJson(context, snakeKeys(result.data));
}

/**
 * Session snapshot, lifecycle and archival state without roster contact details; attendance has its
 * own endpoint. Archiving and restoring have their own endpoints; the archive trail and the web's
 * capability flags are not included.
 */
const WEB_ONLY = new Set<string>(["roster", "archiveEvents", "archiveImpact", "permittedActions", "yearOpen"] satisfies (keyof SessionDetail)[]);

export function sessionV1(detail: SessionDetail) {
  const session = Object.fromEntries(Object.entries(detail).filter(([key]) => !WEB_ONLY.has(key)));
  return snakeKeys({ ...session, rosterCount: detail.roster.length });
}

/**
 * Resolves a session's academy from its id for token clients. Unknown sessions and sessions in
 * academies the caller does not belong to are both 404, so existence is not disclosed.
 */
export async function withSessionAcademy(context: StaffApiContext, sessionId: string, handler: (academyId: string) => Promise<Response>) {
  const academyId = await sessionAcademy(sessionId, context.authority);
  return academyId ? handler(academyId) : apiError(context, "NOT_FOUND");
}

const START_CODES: Record<SessionErrorCode, ApiErrorCode> = {
  validation: "INVALID_REQUEST",
  forbidden: "FORBIDDEN",
  not_found: "NOT_FOUND",
  schedule_unavailable: "SCHEDULE_UNAVAILABLE",
  year_unavailable: "YEAR_CLOSED",
  idempotency_conflict: "IDEMPOTENCY_CONFLICT",
  session_ended: "SESSION_ENDED",
  unavailable: "INTERNAL",
};

const startBody = z.object({ schedule_id: z.guid() }).strict();

/**
 * POST /api/v1/academies/{academyId}/sessions — starts the schedule's session, or opens its live
 * one. The `Idempotency-Key` is the start key: a retry returns the original session (`replayed`),
 * even if it has since ended or been archived. 201 for a new session, 200 otherwise.
 */
export async function startSessionResponse(context: StaffApiContext, request: Request, academyId: string) {
  const key = request.headers.get("idempotency-key")?.trim() ?? "";
  if (!z.guid().safeParse(key).success) {
    return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." });
  }
  const body = startBody.safeParse(await readJson(request));
  if (!body.success || !z.guid().safeParse(academyId).success) {
    return apiError(context, "INVALID_REQUEST", { message: "Send { \"schedule_id\": \"<uuid>\" }." });
  }
  const result = await runStartSession({ academyId, scheduleId: body.data.schedule_id, startKey: key }, context.authority);
  if (!result.ok) return apiError(context, START_CODES[result.code]);
  // Lifecycle is read after the start, so an auto-closed or archived original reports its current state.
  const detail = await getSessionSummary(academyId, result.sessionId, context.authority);
  if (!detail.ok) return readStatusError(context, detail.status);
  return apiJson(
    context,
    { outcome: result.outcome, replayed: result.outcome === "replayed", session: snakeKeys(detail.data) },
    result.outcome === "started" ? 201 : 200,
  );
}

const ARCHIVE_CODES: Record<SessionErrorCode, ApiErrorCode> = { ...START_CODES, year_unavailable: "YEAR_CLOSED" };
const archiveBody = z.object({ expected_version: z.number().int().min(1), note: z.string().trim().max(500).optional() }).strict();
const restoreBody = archiveBody.omit({ note: true });

/**
 * POST /api/v1/sessions/{sessionId}/archive and /restore — the web's session archival (Owner, Head Admin or Admin;
 * open year): archiving a live session ends it too; nothing is deleted and the session stops counting. Send the
 * session's `metadata_version` as `expected_version` (a stale one answers `outcome: "conflict"` with the current
 * session) and an `Idempotency-Key` UUID, reused when retrying. Repeats answer `already_archived` / `not_archived`.
 */
export async function archiveSessionResponse(context: StaffApiContext, request: Request, sessionId: string, action: "archive" | "restore") {
  const key = request.headers.get("idempotency-key")?.trim() ?? "";
  if (!z.guid().safeParse(key).success) {
    return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." });
  }
  if (!z.guid().safeParse(sessionId).success) return apiError(context, "NOT_FOUND");
  const body = (action === "archive" ? archiveBody : restoreBody).safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send { \"expected_version\": <session metadata_version> }." });
  return withSessionAcademy(context, sessionId, async (academyId) => {
    const input = { academyId, sessionId, expectedVersion: body.data.expected_version, idempotencyKey: key, ...("note" in body.data && body.data.note ? { note: body.data.note } : {}) };
    const result = action === "archive" ? await archiveSession(input, context.authority) : await restoreSession(input, context.authority);
    if (!result.ok) return apiError(context, ARCHIVE_CODES[result.code]);
    return apiJson(context, snakeKeys({ outcome: result.outcome, replayed: result.replayed, endedLive: result.endedLive, session: result.session }));
  });
}
