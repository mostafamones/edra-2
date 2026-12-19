import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withPublicApi, withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys } from "@/lib/api/http";
import { platformOrigin } from "@/lib/routing";

import { parseStudentEntryLink, type StudentEntryReference } from "./link";
import { previewStudentEntry } from "./preview.server";
import { isStudentInviteToken, parseStudentJoinState, studentAcademySchema, type StudentJoinState } from "./types";

/**
 * Academy joining for native clients (`/api/v1/student/invitations*`, `/api/v1/student/academies*`),
 * documented in docs/api/student-onboarding.openapi.yaml. The invitation travels in each request body
 * instead of the web portal's pending-invite cookie; resolution and completion call the same database
 * wrappers (`preview_/complete_student_invite`, `preview_/complete_student_booking_entry`) as the
 * caller, which derive identity from the session and recheck every rule. Completion uses the reviewed
 * `confirm_*` wrappers instead, bound to the resolution's opaque confirmation. Nothing links on read.
 */

const reference = z.union([
  z.object({ link: z.string().max(512) }).strict(),
  z.object({ kind: z.enum(["invite", "booking"]), token: z.string().max(64) }).strict(),
]);

function entryFrom(value: z.infer<typeof reference>): StudentEntryReference | null {
  if ("link" in value) return parseStudentEntryLink(value.link, platformOrigin("student"));
  return isStudentInviteToken(value.token) ? { kind: value.kind, token: value.token } : null;
}

/** Contract shape: the database `result` discriminant, snake_case, without the booking form prefill. */
function stateBody(state: StudentJoinState) {
  const { kind, ...rest } = state as StudentJoinState & { prefill?: unknown };
  delete (rest as { prefill?: unknown }).prefill;
  return snakeKeys({ result: kind, ...rest });
}

const POST_ONLY = "POST, OPTIONS";

/**
 * POST /api/v1/student/invitations/preview — credential-free recognition of a scanned or pasted link
 * from signed-in or signed-out screens: academy name and artwork and the open year only.
 */
export const invitationPreview = {
  POST: (request: Request) => withPublicApi(request, POST_ONLY, async (context) => {
    const body = reference.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    const entry = entryFrom(body.data);
    if (!entry) return apiError(context, "INVITATION_INVALID");
    const preview = await previewStudentEntry(entry);
    if (preview.result === "invalid") return apiError(context, "INVITATION_INVALID");
    if (preview.result === "unavailable") return apiError(context, "SERVICE_UNAVAILABLE");
    return apiJson(context, snakeKeys({ kind: preview.kind, academy: preview.academy, year: preview.year }));
  }),
  OPTIONS: (request: Request) => preflight(request, POST_ONLY),
};

async function resolve(context: StaffApiContext, entry: StudentEntryReference): Promise<StudentJoinState> {
  const { data, error } = entry.kind === "booking"
    ? await context.authority.db.rpc("preview_student_booking_entry", { p_token: entry.token })
    : await context.authority.db.rpc("preview_student_invite", { p_token: entry.token });
  return error ? { kind: "error" } : parseStudentJoinState(data);
}

function answer(context: StaffApiContext, state: StudentJoinState) {
  if (state.kind === "error") return apiError(context, "SERVICE_UNAVAILABLE");
  if (state.kind === "unauthenticated") return apiError(context, "UNAUTHENTICATED");
  return apiJson(context, stateBody(state));
}

/**
 * POST /api/v1/student/invitations/resolution — how this invitation applies to the signed-in student:
 * the backend decides the path (existing record to confirm, enrollment choices, already connected, or a
 * blocked state). Read only; repeatable.
 */
export const invitationResolution = {
  POST: (request: Request) => withStudentApi(request, POST_ONLY, "read", async (context) => {
    const body = reference.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    const entry = entryFrom(body.data);
    if (!entry) return apiJson(context, { result: "invalid" });
    return answer(context, await resolve(context, entry));
  }),
  OPTIONS: (request: Request) => preflight(request, POST_ONLY),
};

const confirmation = z.string().regex(/^[0-9a-f]{64}$/);
const completionBody = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("connect"), confirmation }),
  z.object({ intent: z.literal("enroll"), confirmation, track_id: z.guid().nullable(), group_id: z.guid().nullable() }),
]);

/**
 * POST /api/v1/student/invitations/completion — the explicit confirmation. `connect` links the matched
 * current-year record; `enroll` creates new or returning participation with the chosen track and group.
 * Both carry the opaque `confirmation` from the reviewed resolution. The database rechecks the intent
 * and that confirmation under its completion locks (`confirm_student_invite`/`_booking_entry`), so a
 * different record, year or state than the one shown is never linked or enrolled; it answers `changed`
 * without a write and this route returns 409 ENTRY_CHANGED with the fresh resolution. Safe to retry: a
 * completed join answers `connected`.
 */
export const invitationCompletion = {
  POST: (request: Request) => withStudentApi(request, POST_ONLY, "write", async (context) => {
    const raw = await readJson(request, 4096);
    const intent = completionBody.safeParse(raw);
    const target = reference.safeParse(raw && typeof raw === "object" ? pickReference(raw as Record<string, unknown>) : null);
    if (!intent.success || !target.success || !onlyKnownKeys(raw as Record<string, unknown>, intent.data.intent)) return apiError(context, "INVALID_REQUEST");
    const entry = entryFrom(target.data);
    if (!entry) return apiJson(context, { result: "invalid" });

    const args = {
      p_token: entry.token,
      p_intent: intent.data.intent,
      p_confirmation: intent.data.confirmation,
      // Explicit nulls: an undefined argument is dropped from the request and the function is not found.
      p_track_id: (intent.data.intent === "enroll" ? intent.data.track_id : null) as string,
      p_group_id: (intent.data.intent === "enroll" ? intent.data.group_id : null) as string,
    };
    const { data, error } = entry.kind === "booking"
      ? await context.authority.db.rpc("confirm_student_booking_entry", args)
      : await context.authority.db.rpc("confirm_student_invite", args);
    const outcome: StudentJoinState = error ? { kind: "error" } : parseStudentJoinState(data);
    if (outcome.kind !== "changed") return answer(context, outcome);
    const current = await resolve(context, entry);
    if (current.kind === "error" || current.kind === "unauthenticated") return answer(context, current);
    return apiError(context, "ENTRY_CHANGED", { details: { state: stateBody(current) } });
  }),
  OPTIONS: (request: Request) => preflight(request, POST_ONLY),
};

/** Exactly one reference form: a link, or kind and token. Both together are rejected. */
function pickReference(raw: Record<string, unknown>) {
  if ("link" in raw) return "kind" in raw || "token" in raw ? null : { link: raw.link };
  return { kind: raw.kind, token: raw.token };
}

/** Completion accepts only the reference and the intent's own fields: no level, record or student ids. */
function onlyKnownKeys(raw: Record<string, unknown>, intent: "connect" | "enroll") {
  const allowed = new Set(["intent", "confirmation", "link", "kind", "token", ...(intent === "enroll" ? ["track_id", "group_id"] : [])]);
  return Object.keys(raw).every((key) => allowed.has(key));
}

const academyLink = z.object({
  id: z.guid(), name: z.string(), slug: z.string(),
  access: studentAcademySchema.shape.access, participationType: z.enum(["in_person", "online_only"]).nullable(),
});

const READ = "GET, OPTIONS";

/** GET /api/v1/student/academies — the caller's connected academies, for the academy selector and the post-join handoff. */
export const academies = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const { data, error } = await context.authority.db.rpc("list_my_student_academies");
    const parsed = academyLink.array().safeParse(data);
    if (error || !parsed.success) return apiError(context, "SERVICE_UNAVAILABLE");
    return apiJson(context, { academies: snakeKeys(parsed.data) });
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/**
 * GET /api/v1/student/academies/{academyId} — one connected academy: registration, current-year record
 * and access state (including not started and suspended). Not connected answers 404 like an unknown id.
 */
export const academy = {
  GET: (request: Request, params: { academyId: string }) => withStudentApi(request, READ, "read", async (context) => {
    if (!z.guid().safeParse(params.academyId).success) return apiError(context, "NOT_FOUND");
    const list = await context.authority.db.rpc("list_my_student_academies");
    const links = academyLink.array().safeParse(list.data);
    if (list.error || !links.success) return apiError(context, "SERVICE_UNAVAILABLE");
    const link = links.data.find((item) => item.id === params.academyId);
    if (!link) return apiError(context, "NOT_FOUND");
    const { data, error } = await context.authority.db.rpc("get_my_student_academy", { p_slug: link.slug });
    if (error) return apiError(context, "SERVICE_UNAVAILABLE");
    if (data === null) return apiError(context, "NOT_FOUND");
    const parsed = studentAcademySchema.safeParse(data);
    return parsed.success ? apiJson(context, snakeKeys(parsed.data)) : apiError(context, "SERVICE_UNAVAILABLE");
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
