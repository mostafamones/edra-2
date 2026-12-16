import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { playbackUrls } from "@/lib/video/mux";
import {
  authorizeLearningMaterial, extendLearningAccess, learningErrorCode, redeemLearningCoupon, saveLearningProgress, startLearningProgress,
  type LearningMaterial,
} from "@/modules/content/server";

import { connectedAcademy } from "./v1";

/**
 * Student player, materials, progress and lesson access commands for native clients, documented in
 * docs/api/student-playback.md and docs/api/student-playback.openapi.yaml:
 *
 * - POST …/lessons/{lessonId}/items/{itemId}/authorization: short-lived playback or document credentials
 * - POST …/lessons/{lessonId}/progress-sessions and PUT …/progress-sessions/{sessionId}: unique-watch progress
 * - POST …/lessons/{lessonId}/coupon-redemptions and POST …/lessons/{lessonId}/extension: access, keyed by the
 *   required `Idempotency-Key`, which becomes the database request id and grant id
 *
 * Every operation runs as the bearer (student accounts only) through the same content commands as the cookie
 * portal, after the caller's connected-academy check (suspension, learning not started, no current year).
 * Provider credentials, signing keys, asset ids and storage paths never leave the server; provider failures
 * answer a retryable 503 without provider detail.
 */

const COMMAND = "POST, OPTIONS";
const SAVE = "PUT, OPTIONS";
const guid = z.guid();

type Params = { academyId: string; lessonId: string };
type Refusal = { code: ApiErrorCode; details?: unknown; retryAfter?: number };

/** Database and command codes shared by every operation here; handlers override where a code means more. */
const REFUSALS: Record<string, Refusal> = {
  EDRA_SESSION_INACTIVE: { code: "UNAUTHENTICATED" },
  student_unavailable: { code: "LEARNING_UNAVAILABLE", details: { reason: "unavailable" } },
  year_closed: { code: "LEARNING_UNAVAILABLE", details: { reason: "no_current_year" } },
  content_unavailable: { code: "NOT_FOUND" },
  not_found: { code: "NOT_FOUND" },
  forbidden: { code: "NOT_FOUND" },
  validation: { code: "INVALID_REQUEST" },
  access_required: { code: "LESSON_ACCESS_REQUIRED" },
  access_expired: { code: "LESSON_ACCESS_REQUIRED" },
  lesson_order_required: { code: "LESSON_ORDER_REQUIRED" },
  material_unavailable: { code: "MATERIAL_UNAVAILABLE" },
  progress_unavailable: { code: "PROGRESS_UNAVAILABLE", details: { reason: "duration" } },
  content_conflict: { code: "PROGRESS_UNAVAILABLE", details: { reason: "content_changed" } },
  request_conflict: { code: "IDEMPOTENCY_CONFLICT" },
  code_unavailable: { code: "COUPON_UNAVAILABLE" },
  unavailable: { code: "COUPON_UNAVAILABLE" },
  code_used: { code: "COUPON_USED" },
  coupon_type_mismatch: { code: "COUPON_TYPE_MISMATCH" },
  prerequisites_required: { code: "PREREQUISITES_REQUIRED" },
  coupon_rate_limited: { code: "THROTTLED", retryAfter: 600 },
  extension_used: { code: "EXTENSION_USED" },
  previous_access_required: { code: "EXTENSION_NOT_ELIGIBLE", details: { reason: "never_granted" } },
  access_not_expired: { code: "EXTENSION_NOT_ELIGIBLE", details: { reason: "active" } },
  access_revoked: { code: "EXTENSION_NOT_ELIGIBLE", details: { reason: "revoked" } },
  provider_unavailable: { code: "SERVICE_UNAVAILABLE", details: { reason: "provider" } },
};

/** Maps a refused command; anything unexpected is logged and answered as a retryable outage with no detail. */
function refusal(context: StaffApiContext, error: unknown, overrides: Record<string, Refusal> = {}) {
  // Inputs are validated before the command runs, so a parse failure here is an unexpected database answer.
  const code = learningErrorCode(error);
  const known = code ? overrides[code] ?? REFUSALS[code] : undefined;
  // Provider failures are logged server side; their messages never reach the client.
  if (!known || code === "provider_unavailable") console.error(error);
  return known ? apiError(context, known.code, { details: known.details, retryAfter: known.retryAfter }) : apiError(context, "SERVICE_UNAVAILABLE");
}

/** The connected, learning academy and a well-formed lesson id, or the response refusing them. */
async function lessonScope(context: StaffApiContext, params: Params): Promise<Response | null> {
  const academy = await connectedAcademy(context, params.academyId);
  if (academy instanceof Response) return academy;
  return guid.safeParse(params.lessonId).success ? null : apiError(context, "NOT_FOUND");
}

/** The required `Idempotency-Key` (a UUID created per user action and reused on retry), or null. */
function idempotencyKey(request: Request) {
  const value = request.headers.get("idempotency-key")?.trim() ?? "";
  return guid.safeParse(value).success ? value.toLowerCase() : null;
}
const KEY_REQUIRED = "Send an Idempotency-Key header containing a UUID; reuse it when retrying.";

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/** The external shape of issued material credentials: URLs and expiry only, never provider or storage ids. */
function materialBody(itemId: string, material: LearningMaterial) {
  switch (material.kind) {
    case "video": {
      const urls = playbackUrls(material.playbackId, { playback: material.token, thumbnail: material.thumbnailToken, storyboard: material.storyboardToken });
      return { itemId, kind: "video", source: "stream", streamUrl: urls.stream, thumbnailUrl: urls.thumbnail, storyboardUrl: urls.storyboard, expiresAt: iso(material.expires) };
    }
    case "youtube": return { itemId, kind: "video", source: "youtube", youtubeId: material.youtubeId, expiresAt: iso(material.expires) };
    case "placeholder": return { itemId, kind: "video", source: "placeholder", expiresAt: iso(material.expires) };
    case "document": return { itemId, kind: "document", url: material.url, expiresAt: iso(material.expires) };
  }
}

const receiptBody = (receipt: { grantId: string; issuedAt: string; expiresAt: string; previousExpiry: string | null }) =>
  snakeKeys({ grant: { id: receipt.grantId, issuedAt: receipt.issuedAt, expiresAt: receipt.expiresAt, previousExpiry: receipt.previousExpiry } });

/**
 * POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/items/{itemId}/authorization — credentials for one
 * explanation, document or answer item after the database rechecks current access (and, for explanations, the
 * required order). Repeat it to renew before `expires_at`; a refusal means playback must stop.
 */
export const authorization = {
  POST: (request: Request, params: Params & { itemId: string }) => withStudentApi(request, COMMAND, "read", async (context) => {
    const refused = await lessonScope(context, params);
    if (refused) return refused;
    if (!guid.safeParse(params.itemId).success) return apiError(context, "NOT_FOUND");
    try {
      const material = await authorizeLearningMaterial({ academyId: params.academyId, lessonId: params.lessonId, itemId: params.itemId }, context.authority);
      return apiJson(context, snakeKeys(materialBody(params.itemId, material)));
    } catch (error) {
      return refusal(context, error);
    }
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};

const startBody = z.object({ item_id: z.guid() }).strict();

/**
 * POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/progress-sessions — opens a progress session for one
 * explanation or answer video. Each call opens a new session and makes it the one that moves the resume position.
 */
export const progressSessions = {
  POST: (request: Request, params: Params) => withStudentApi(request, COMMAND, "write", async (context) => {
    const refused = await lessonScope(context, params);
    if (refused) return refused;
    const body = startBody.safeParse(await readJson(request));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    try {
      const session = await startLearningProgress({ academyId: params.academyId, lessonId: params.lessonId, itemId: body.data.item_id }, context.authority);
      return apiJson(context, snakeKeys({ sessionId: session.sessionId, itemId: body.data.item_id, tracked: session.durationSeconds !== null,
        durationSeconds: session.durationSeconds, positionSeconds: session.positionSeconds }), 201);
    } catch (error) {
      return refusal(context, error);
    }
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};

const seconds = z.number().finite().min(0).max(43200);
const checkpointBody = z.object({
  sequence: z.number().int().positive().max(2147483647),
  position_seconds: seconds,
  ranges: z.array(z.tuple([seconds, seconds])).max(100),
}).strict();

/**
 * PUT /api/v1/student/academies/{academyId}/lessons/{lessonId}/progress-sessions/{sessionId} — one checkpoint. Only a
 * sequence above the session's last accepted one is applied, so repeating a checkpoint is safe and answers the
 * current totals.
 */
export const progressSession = {
  PUT: (request: Request, params: Params & { sessionId: string }) => withStudentApi(request, SAVE, "write", async (context) => {
    const refused = await lessonScope(context, params);
    if (refused) return refused;
    if (!guid.safeParse(params.sessionId).success) return apiError(context, "NOT_FOUND");
    const body = checkpointBody.safeParse(await readJson(request));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    try {
      const saved = await saveLearningProgress({ academyId: params.academyId, lessonId: params.lessonId, sessionId: params.sessionId,
        sequence: body.data.sequence, position: body.data.position_seconds, ranges: body.data.ranges }, context.authority);
      return apiJson(context, snakeKeys(saved));
    } catch (error) {
      // The RPC uses the same refusal for an invalid session and a material that is no longer available.
      return refusal(context, error, { material_unavailable: { code: "PROGRESS_UNAVAILABLE", details: { reason: "session" } } });
    }
  }),
  OPTIONS: (request: Request) => preflight(request, SAVE),
};

const couponBody = z.object({ code: z.string().min(1).max(100) }).strict();

/**
 * POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/coupon-redemptions — redeems a coupon on this lesson.
 * The same key and code return the first receipt; the same key with another code answers IDEMPOTENCY_CONFLICT.
 */
export const couponRedemptions = {
  POST: (request: Request, params: Params) => withStudentApi(request, COMMAND, "write", async (context) => {
    const key = idempotencyKey(request);
    if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
    const refused = await lessonScope(context, params);
    if (refused) return refused;
    const body = couponBody.safeParse(await readJson(request));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    try {
      const receipt = await redeemLearningCoupon({ academyId: params.academyId, lessonId: params.lessonId, requestId: key, code: body.data.code }, context.authority);
      return apiJson(context, receiptBody(receipt));
    } catch (error) {
      if (error instanceof z.ZodError && error.issues.some((issue) => issue.path[0] === "code")) {
        return apiError(context, "COUPON_UNAVAILABLE", { details: { reason: "format" } });
      }
      return refusal(context, error);
    }
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};

/**
 * POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/extension — spends the academy's single annual 48-hour
 * self-service extension on this expired lesson. The request has no body. A replay with the same key returns the first receipt and never
 * spends the allowance again.
 */
export const extension = {
  POST: (request: Request, params: Params) => withStudentApi(request, COMMAND, "write", async (context) => {
    const key = idempotencyKey(request);
    if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
    const refused = await lessonScope(context, params);
    if (refused) return refused;
    try {
      return apiJson(context, receiptBody(await extendLearningAccess({ academyId: params.academyId, lessonId: params.lessonId, requestId: key }, context.authority)));
    } catch (error) {
      return refusal(context, error);
    }
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};
