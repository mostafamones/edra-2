/**
 * Response conventions for the versioned external API (`/api/v1`): JSON bodies, stable upper-case
 * error codes with a request id, `Cache-Control: no-store`, and CORS only for configured browser
 * origins. Native clients do not need CORS.
 */

export type ApiErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHENTICATED"
  | "AMBIGUOUS_AUTHENTICATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "ENDPOINT_RETIRED"
  | "STUDENT_NOT_FOUND"
  | "ATTENDANCE_CONFLICT"
  | "ATTENDANCE_REVIEW_STALE"
  | "REVIEW_REQUIRED"
  | "PUBLICATION_STALE"
  | "SESSION_ENDED"
  | "SESSION_ARCHIVED"
  | "YEAR_CLOSED"
  | "SCHEDULE_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "NOT_ON_ROSTER"
  | "STUDENT_ARCHIVED"
  | "STUDENT_CODES_DISABLED"
  | "STUDENT_CODE_RETIRED"
  | "STUDENT_CHANGED"
  | "STUDENT_CODE_NOT_FOUND"
  | "STUDENT_CODE_AMBIGUOUS"
  | "ASSIGNMENT_CONFLICT"
  | "ASSIGNMENT_REFUSED"
  | "EXAM_REFUSED"
  | "ASSIGNMENT_NOT_OPEN"
  | "ASSIGNMENT_CLOSED"
  | "MARKS_CONFLICT"
  | "NOT_A_RECIPIENT"
  | "INVALID_SCORE"
  | "UNKNOWN_PART"
  | "HAS_MARKS"
  | "PUBLICATION_REJECTED"
  | "THROTTLED"
  | "NOT_PERMITTED"
  | "CONCERN_SETTLED"
  | "CONCERN_STALE"
  | "MESSAGE_NOT_FOUND"
  | "MESSAGE_DELETED"
  | "EDIT_EXPIRED"
  | "REPLY_UNAVAILABLE"
  | "INVALID_MENTION"
  | "INVALID_PARTICIPANT"
  | "ATTACHMENT_UNAVAILABLE"
  | "RECORD_UNAVAILABLE"
  | "ATTACHMENT_LIMIT"
  | "ATTACHMENT_TOO_LARGE"
  | "UNSUPPORTED_MEDIA"
  | "VOICE_TOO_LONG"
  | "ANNOUNCEMENT_STALE"
  | "ANNOUNCEMENT_STATE"
  | "ANNOUNCEMENT_WITHDRAWN"
  | "NO_ANNOUNCEMENT_SCOPE"
  | "AUDIENCE_REJECTED"
  | "TARGET_UNAVAILABLE"
  | "RECORD_RELEASED"
  | "NO_RECIPIENTS"
  | "UNEXPECTED_CREDENTIALS"
  | "STUDENT_ACCOUNT_REQUIRED"
  | "ACCOUNT_PHONE_UNVERIFIED"
  | "ACCOUNT_CONFLICT"
  | "SIGNUP_USE_CODE"
  | "VERIFICATION_PENDING"
  | "VERIFICATION_ENDED"
  | "ALREADY_REGISTERED"
  | "SIGNUP_CONFLICT"
  | "SIGNUP_COMPLETED"
  | "WEAK_PASSWORD"
  | "INVALID_CODE"
  | "RECOVERY_EXPIRED"
  | "SIGN_OUT_INCOMPLETE"
  | "SAME_PHONE"
  | "SETUP_COMPLETE"
  | "PARENT_LINK_UNAVAILABLE"
  | "PROFILE_INCOMPLETE"
  | "UNSUPPORTED_RECIPIENT"
  | "DELIVERY_FAILED"
  | "INVITATION_INVALID"
  | "ENTRY_CHANGED"
  | "LEARNING_UNAVAILABLE"
  | "LESSON_ACCESS_REQUIRED"
  | "LESSON_ORDER_REQUIRED"
  | "MATERIAL_UNAVAILABLE"
  | "PROGRESS_UNAVAILABLE"
  | "COUPON_UNAVAILABLE"
  | "COUPON_USED"
  | "COUPON_TYPE_MISMATCH"
  | "PREREQUISITES_REQUIRED"
  | "EXTENSION_USED"
  | "EXTENSION_NOT_ELIGIBLE"
  | "SERVICE_UNAVAILABLE"
  | "DUPLICATE_STUDENT_PHONE"
  | "INVALID_PLACEMENT"
  | "STALE_RECORD"
  | "ARCHIVED_RECORD"
  | "STALE_SUSPENSION"
  | "GROUP_IN_USE"
  | "GROUP_NAME_TAKEN"
  | "STUDENT_UNAVAILABLE"
  | "ACCESS_CONFLICT"
  | "CONTENT_CONFLICT"
  | "CONTENT_ARCHIVED"
  | "CONTENT_REJECTED"
  | "EXAM_CONFLICT"
  | "EXAM_REJECTED"
  | "COUPON_TYPE_EXISTS"
  | "COUPON_TYPE_IN_USE"
  | "INTERNAL";

const STATUS: Record<ApiErrorCode, number> = {
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  AMBIGUOUS_AUTHENTICATION: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  ENDPOINT_RETIRED: 410,
  STUDENT_NOT_FOUND: 404,
  ATTENDANCE_CONFLICT: 409,
  ATTENDANCE_REVIEW_STALE: 409,
  REVIEW_REQUIRED: 409,
  PUBLICATION_STALE: 409,
  SESSION_ENDED: 409,
  SESSION_ARCHIVED: 409,
  YEAR_CLOSED: 409,
  SCHEDULE_UNAVAILABLE: 409,
  IDEMPOTENCY_CONFLICT: 409,
  NOT_ON_ROSTER: 422,
  STUDENT_ARCHIVED: 409,
  STUDENT_CODES_DISABLED: 409,
  STUDENT_CODE_RETIRED: 409,
  STUDENT_CHANGED: 409,
  STUDENT_CODE_NOT_FOUND: 404,
  STUDENT_CODE_AMBIGUOUS: 409,
  ASSIGNMENT_CONFLICT: 409,
  ASSIGNMENT_REFUSED: 409,
  EXAM_REFUSED: 409,
  ASSIGNMENT_NOT_OPEN: 409,
  ASSIGNMENT_CLOSED: 409,
  MARKS_CONFLICT: 409,
  NOT_A_RECIPIENT: 422,
  INVALID_SCORE: 422,
  UNKNOWN_PART: 422,
  HAS_MARKS: 409,
  PUBLICATION_REJECTED: 409,
  THROTTLED: 429,
  NOT_PERMITTED: 403,
  CONCERN_SETTLED: 409,
  CONCERN_STALE: 409,
  MESSAGE_NOT_FOUND: 404,
  MESSAGE_DELETED: 409,
  EDIT_EXPIRED: 409,
  REPLY_UNAVAILABLE: 409,
  INVALID_MENTION: 422,
  INVALID_PARTICIPANT: 422,
  ATTACHMENT_UNAVAILABLE: 409,
  RECORD_UNAVAILABLE: 409,
  ATTACHMENT_LIMIT: 422,
  ATTACHMENT_TOO_LARGE: 422,
  UNSUPPORTED_MEDIA: 422,
  VOICE_TOO_LONG: 422,
  ANNOUNCEMENT_STALE: 409,
  ANNOUNCEMENT_STATE: 409,
  ANNOUNCEMENT_WITHDRAWN: 409,
  NO_ANNOUNCEMENT_SCOPE: 403,
  AUDIENCE_REJECTED: 403,
  TARGET_UNAVAILABLE: 422,
  RECORD_RELEASED: 422,
  NO_RECIPIENTS: 422,
  UNEXPECTED_CREDENTIALS: 400,
  STUDENT_ACCOUNT_REQUIRED: 403,
  ACCOUNT_PHONE_UNVERIFIED: 403,
  SIGNUP_USE_CODE: 409,
  VERIFICATION_PENDING: 409,
  VERIFICATION_ENDED: 410,
  ALREADY_REGISTERED: 409,
  SIGNUP_CONFLICT: 409,
  SIGNUP_COMPLETED: 409,
  WEAK_PASSWORD: 422,
  INVALID_CODE: 422,
  RECOVERY_EXPIRED: 401,
  SIGN_OUT_INCOMPLETE: 502,
  SAME_PHONE: 422,
  SETUP_COMPLETE: 409,
  PARENT_LINK_UNAVAILABLE: 409,
  PROFILE_INCOMPLETE: 409,
  UNSUPPORTED_RECIPIENT: 422,
  DELIVERY_FAILED: 502,
  INVITATION_INVALID: 404,
  ENTRY_CHANGED: 409,
  LEARNING_UNAVAILABLE: 403,
  LESSON_ACCESS_REQUIRED: 403,
  LESSON_ORDER_REQUIRED: 409,
  MATERIAL_UNAVAILABLE: 409,
  PROGRESS_UNAVAILABLE: 409,
  COUPON_UNAVAILABLE: 422,
  COUPON_USED: 409,
  COUPON_TYPE_MISMATCH: 422,
  PREREQUISITES_REQUIRED: 409,
  EXTENSION_USED: 409,
  EXTENSION_NOT_ELIGIBLE: 409,
  ACCOUNT_CONFLICT: 409,
  SERVICE_UNAVAILABLE: 503,
  DUPLICATE_STUDENT_PHONE: 409,
  INVALID_PLACEMENT: 422,
  STALE_RECORD: 409,
  ARCHIVED_RECORD: 409,
  STALE_SUSPENSION: 409,
  GROUP_IN_USE: 409,
  GROUP_NAME_TAKEN: 409,
  STUDENT_UNAVAILABLE: 409,
  ACCESS_CONFLICT: 409,
  CONTENT_CONFLICT: 409,
  CONTENT_ARCHIVED: 409,
  CONTENT_REJECTED: 422,
  EXAM_CONFLICT: 409,
  EXAM_REJECTED: 422,
  COUPON_TYPE_EXISTS: 409,
  COUPON_TYPE_IN_USE: 409,
  INTERNAL: 500,
};

const MESSAGES: Record<ApiErrorCode, string> = {
  INVALID_REQUEST: "The request is not valid.",
  UNAUTHENTICATED: "Sign in again: the access token is missing, invalid, or expired.",
  AMBIGUOUS_AUTHENTICATION: "Send either a bearer token or a browser session, not both.",
  FORBIDDEN: "You are not a staff member of this academy.",
  NOT_FOUND: "Not found.",
  ENDPOINT_RETIRED: "This endpoint is retired. Quizzes are now exams: use the /api/v1/academies/{academyId}/exams and /api/v1/exams/{examId} endpoints.",
  STUDENT_NOT_FOUND: "No student with this identifier exists for this session's academy and year.",
  ATTENDANCE_CONFLICT: "Someone else changed this attendance first. Review the current values and try again.",
  ATTENDANCE_REVIEW_STALE: "Attendance changed after you reviewed it. Nothing was saved; review the latest values (details.revision) and try again.",
  REVIEW_REQUIRED: "This student is marked absent or excused. A staff member must review the change.",
  PUBLICATION_STALE: "Attendance changed after you reviewed it. Refresh and review again before finalizing.",
  SESSION_ENDED: "This session has ended. Check-ins are only accepted while it is live.",
  SESSION_ARCHIVED: "This session is archived. Its attendance is read-only and does not count.",
  YEAR_CLOSED: "This academic year is closed. Attendance is read-only.",
  SCHEDULE_UNAVAILABLE: "This schedule is archived or unavailable and can no longer start sessions.",
  IDEMPOTENCY_CONFLICT: "This Idempotency-Key was already used for a different request.",
  NOT_ON_ROSTER: "This student is not on the session's roster. A staff member must review it.",
  STUDENT_ARCHIVED: "This student record is archived. Restore it before adding the student to a session.",
  STUDENT_CODES_DISABLED: "Student codes are turned off for this academy. Check the student in with annual_student_record_id.",
  STUDENT_CODE_RETIRED: "This code is no longer active. Use the student's current code or annual_student_record_id.",
  STUDENT_CHANGED: "This code now identifies a different student than the one previewed. Nothing was saved; resolve the code again.",
  STUDENT_CODE_NOT_FOUND: "No student in this session's academy has this code.",
  STUDENT_CODE_AMBIGUOUS: "This code was issued to more than one student. Use annual_student_record_id; staff must issue a new code.",
  ASSIGNMENT_CONFLICT: "Someone else changed this assignment first. Review the latest version and try again.",
  ASSIGNMENT_REFUSED: "This assignment work was refused (details.reason).",
  EXAM_REFUSED: "This exam action was refused (details.reason).",
  ASSIGNMENT_NOT_OPEN: "This assignment is not ready for marking, or it is archived.",
  ASSIGNMENT_CLOSED: "This assignment is closed, so no newly received work can be recorded.",
  MARKS_CONFLICT: "This student's marks changed after you loaded them. Review the current values and try again.",
  NOT_A_RECIPIENT: "This student is not a recipient of this assignment.",
  INVALID_SCORE: "A score must be a string from 0 up to the part's maximum with at most two decimals.",
  UNKNOWN_PART: "A part_id does not belong to this assignment.",
  HAS_MARKS: "This student already has marks. Clear them first.",
  PUBLICATION_REJECTED: "Nothing was announced: some selected results are stale, incomplete, or not eligible. See details.failures.",
  THROTTLED: "Too many requests. Retry after the indicated delay.",
  NOT_PERMITTED: "Only a participating Owner, Head Admin or Admin can do this.",
  CONCERN_SETTLED: "This concern is settled. Reopen it before changing the conversation.",
  CONCERN_STALE: "This concern changed. Review the latest state (expected_version) and try again.",
  MESSAGE_NOT_FOUND: "This message no longer exists.",
  MESSAGE_DELETED: "This message was deleted.",
  EDIT_EXPIRED: "Messages can only be edited within five minutes of sending.",
  REPLY_UNAVAILABLE: "The message you replied to was deleted.",
  INVALID_MENTION: "A mentioned person is not a participant of this concern.",
  INVALID_PARTICIPANT: "A selected person is not active staff of this academy.",
  ATTACHMENT_UNAVAILABLE: "This attachment is no longer available. Remove it and try again.",
  RECORD_UNAVAILABLE: "A record is no longer available. Remove it and try again.",
  ATTACHMENT_LIMIT: "Too many attachments: at most 10 per message.",
  ATTACHMENT_TOO_LARGE: "Files can be up to 25 MB.",
  UNSUPPORTED_MEDIA: "This voice note could not be checked.",
  VOICE_TOO_LONG: "Voice notes can be up to 5 minutes.",
  ANNOUNCEMENT_STALE: "This announcement changed. Read it again (version) and retry.",
  ANNOUNCEMENT_STATE: "This announcement is not in a state that allows this action.",
  ANNOUNCEMENT_WITHDRAWN: "This announcement was withdrawn.",
  NO_ANNOUNCEMENT_SCOPE: "No announcement audience is assigned to you. An academy manager assigns grades and groups.",
  AUDIENCE_REJECTED: "Part of the audience is outside your assigned grades and groups. Nothing was published.",
  TARGET_UNAVAILABLE: "Part of the audience is not available in this academy's open year.",
  RECORD_RELEASED: "Students can already see the publication record, so it cannot hold the announcement.",
  NO_RECIPIENTS: "This audience has no recipients.",
  UNEXPECTED_CREDENTIALS: "This endpoint takes no credentials. Send it without an Authorization header or session cookie.",
  STUDENT_ACCOUNT_REQUIRED: "Staff accounts cannot use the student API.",
  ACCOUNT_PHONE_UNVERIFIED: "The account phone is not verified.",
  SIGNUP_USE_CODE: "WhatsApp-message signup is not enabled. Create the account with the Supabase phone code flow instead.",
  VERIFICATION_PENDING: "The WhatsApp message has not been received yet.",
  VERIFICATION_ENDED: "This verification can no longer be used. Start a new one (details.status).",
  ALREADY_REGISTERED: "An account already uses this phone number. Sign in instead.",
  SIGNUP_CONFLICT: "An account cannot be created for this number. Contact the academy.",
  SIGNUP_COMPLETED: "This signup is already complete. Sign in with the chosen password.",
  WEAK_PASSWORD: "Choose a stronger password (at least 8 characters).",
  INVALID_CODE: "The code is incorrect or has expired.",
  RECOVERY_EXPIRED: "The recovery verification expired or was already used. Request a new code.",
  SIGN_OUT_INCOMPLETE: "The password was changed, but other sessions could not be signed out. Sign in with the new password and sign out everywhere.",
  SAME_PHONE: "The parent number must differ from the account phone.",
  SETUP_COMPLETE: "Student setup is already complete.",
  PARENT_LINK_UNAVAILABLE: "WhatsApp-message parent verification is not enabled. Use parent codes instead.",
  PROFILE_INCOMPLETE: "Verify the parent number before choosing the level.",
  UNSUPPORTED_RECIPIENT: "Codes cannot be sent to this number.",
  DELIVERY_FAILED: "The WhatsApp code could not be sent. Try again.",
  INVITATION_INVALID: "This invitation is not valid. Check the link or ask the academy for a new one.",
  ENTRY_CHANGED: "The joining state changed since it was shown. Nothing was saved; show details.state and confirm again.",
  LEARNING_UNAVAILABLE: "Learning in this academy is not available to you right now (details.reason). Contact the academy.",
  LESSON_ACCESS_REQUIRED: "Active access to this lesson is required. Read the lesson again for its current state.",
  LESSON_ORDER_REQUIRED: "Finish the earlier required lesson first. Read the lesson again for its blocker.",
  MATERIAL_UNAVAILABLE: "This material cannot be opened now.",
  PROGRESS_UNAVAILABLE: "Playback progress cannot be saved for this video now (details.reason). Start a new progress session or play without tracking.",
  COUPON_UNAVAILABLE: "This coupon is not available.",
  COUPON_USED: "A coupon was already redeemed for this lesson.",
  COUPON_TYPE_MISMATCH: "This coupon does not match this lesson's coupon type.",
  PREREQUISITES_REQUIRED: "This lesson's unlock and submission requirements aren't met yet.",
  EXTENSION_USED: "This academy's extension for this academic year has already been used.",
  EXTENSION_NOT_ELIGIBLE: "This lesson cannot be extended (details.reason).",
  ACCOUNT_CONFLICT: "The account state changed or this action is blocked (details.reason).",
  SERVICE_UNAVAILABLE: "The service is temporarily unavailable. Retry later.",
  DUPLICATE_STUDENT_PHONE: "Another student this year already uses this student phone number.",
  INVALID_PLACEMENT: "The group must be active, in the student's level, and level-wide or in the student's track.",
  STALE_RECORD: "This record changed since you loaded it. Nothing was saved; reload and review it.",
  ARCHIVED_RECORD: "This record is archived. Restore it first.",
  STALE_SUSPENSION: "Online access changed since you reviewed it. Nothing was changed; reload the selection and confirm again.",
  GROUP_IN_USE: "Schedules or student records use this group, so its grade or track can't change and it can't be archived.",
  GROUP_NAME_TAKEN: "An active group in this grade already uses this name.",
  STUDENT_UNAVAILABLE: "This student's account or placement can't receive access to this lesson.",
  ACCESS_CONFLICT: "Access or published content changed since you reviewed it. Nothing changed; reload and review again.",
  CONTENT_CONFLICT: "Someone changed this lesson. Reload it before saving again.",
  CONTENT_ARCHIVED: "Restore this lesson before editing it.",
  CONTENT_REJECTED: "This change isn't possible for this lesson.",
  EXAM_CONFLICT: "This exam or the student's work changed. Review the latest version and try again.",
  EXAM_REJECTED: "This change isn't possible for this exam right now.",
  COUPON_TYPE_EXISTS: "A coupon type with this name already exists for this year.",
  COUPON_TYPE_IN_USE: "Lessons still use this coupon type. Change their coupon type first.",
  INTERNAL: "Something went wrong. Retry with the same Idempotency-Key.",
};

export const API_ALLOWED_HEADERS = "Authorization, Content-Type, Idempotency-Key, If-None-Match";
const EXPOSED_HEADERS = "X-Request-Id, Retry-After, Server-Timing, ETag";

/** Browser origins allowed to call the API, from the server-only EDRA_API_ALLOWED_ORIGINS list. */
export function allowedOrigins(): string[] {
  return (process.env.EDRA_API_ALLOWED_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
}

export function corsHeaders(origin: string | null, methods: string): Record<string, string> {
  if (!origin || !allowedOrigins().includes(origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": API_ALLOWED_HEADERS,
    "Access-Control-Expose-Headers": EXPOSED_HEADERS,
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** Unauthenticated preflight. It grants nothing by itself: every real request still needs a token. */
export function preflight(request: Request, methods: string) {
  return new Response(null, { status: 204, headers: { ...corsHeaders(request.headers.get("origin"), methods), "Cache-Control": "no-store" } });
}

export type ApiContext = { requestId: string; origin: string | null; methods: string };

function headers(context: ApiContext, extra?: Record<string, string>) {
  return { ...corsHeaders(context.origin, context.methods), "Cache-Control": "no-store", "X-Request-Id": context.requestId, ...extra };
}

export function apiJson(context: ApiContext, body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return Response.json(body, { status, headers: headers(context, extraHeaders) });
}

export function apiJsonText(context: ApiContext, serializedJson: string, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(serializedJson, { status, headers: headers(context, { "Content-Type": "application/json", ...extraHeaders }) });
}

export function apiNotModified(context: ApiContext, etag: string) {
  return new Response(null, { status: 304, headers: headers(context, { ETag: etag }) });
}

export function apiError(
  context: ApiContext, code: ApiErrorCode, extra?: { details?: unknown; retryAfter?: number; message?: string; status?: number },
) {
  const body = {
    error: { code, message: extra?.message ?? MESSAGES[code], request_id: context.requestId, ...(extra?.details === undefined ? {} : { details: extra.details }) },
  };
  return Response.json(body, {
    status: extra?.status ?? STATUS[code],
    headers: headers(context, extra?.retryAfter ? { "Retry-After": String(extra.retryAfter) } : undefined),
  });
}

/** Converts camelCase object keys to snake_case, recursively, for the external JSON contract. */
export function snakeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snakeKeys);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), snakeKeys(item)]));
  }
  return value;
}

/** Parses a JSON request body, or null when it is missing, too large, or malformed. */
export async function readJson(request: Request, maxBytes = 256 * 1024): Promise<unknown | null> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return null;
  try {
    const text = await request.text();
    if (text.length > maxBytes) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}
