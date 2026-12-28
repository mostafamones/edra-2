import "@tanstack/react-start/server-only";

import { z } from "zod";

import { knownArtworkId } from "@/lib/artwork/schema";
import { buildCurriculum, inheritedArtwork, type InheritedArtwork } from "./curriculum";
import { academyInstant } from "@/lib/academy-time";
import { afterResponse } from "@/lib/server/after-response";
import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { VIDEO_NOT_CONFIGURED } from "@/lib/video/bunny";
import { contentCallerAs, contentMessage, readContentLesson, readContentWorkspace, readLessonHistory, readLessonPublication } from "./data";
import { readAssessmentOptions } from "./options.server";
import { canEditLesson, documentSchema, isLessonInReview, type ContentDocument, type ContentLesson } from "./types";
import { historyEntries } from "./revisions";
import { completeDocument, startUpload, videoState } from "./uploads.server";

/**
 * Staff lessons for the bearer `/api/v1` contract (snake_case JSON), documented in docs/api/learning.openapi.yaml:
 * the content workspace's catalog, a lesson's working draft, history and publication, the existing-assessment
 * picker, and uploads. Every command is the web's RPC run as the token's user (`contentCallerAs`), so the
 * database decides editing rights (managers any lesson, instructors their own unarchived ones), manager-only
 * publication, review, archive/restore, open years, optimistic versions and attachment rules. Published snapshots
 * are immutable: editing the working draft never changes what students see. No assessment authoring here.
 */

const guid = (value: string) => z.guid().safeParse(value).success;

/** RPC error code → API code; the body carries the web's message (`contentMessage`). */
const CODES: Record<string, ApiErrorCode> = {
  forbidden: "FORBIDDEN",
  not_found: "NOT_FOUND",
  year_closed: "YEAR_CLOSED",
  content_conflict: "CONTENT_CONFLICT",
  schedule_conflict: "CONTENT_CONFLICT",
  curriculum_conflict: "CONTENT_CONFLICT",
  archived: "CONTENT_ARCHIVED",
  validation: "INVALID_REQUEST",
};
const REJECTED = new Set([
  "explanation_required", "assets_not_ready", "incompatible_assessment", "assessment_already_attached", "attachment_locked",
  "answer_requires_assessment", "invalid_asset", "invalid_attachment", "asset_deleting", "coupon_type_mismatch", "invalid_prerequisite",
  "prerequisite_cycle", "invalid_lesson_type", "lesson_type_retired", "confirmation_required", "nothing_to_publish", "schedule_in_past",
  "scheduler_authority_lost",
]);

function failure(context: StaffApiContext, error: { message?: string } | null, details?: unknown) {
  const code = error?.message ?? "";
  const api = CODES[code] ?? (REJECTED.has(code) ? "CONTENT_REJECTED" : null);
  if (!api) return apiError(context, "INTERNAL");
  return apiError(context, api, { message: contentMessage(code), ...(details === undefined ? {} : { details }) });
}

async function caller(context: StaffApiContext, academyId: string) {
  try {
    return await contentCallerAs(context.authority, academyId);
  } catch {
    return null;
  }
}

type Actor = NonNullable<Awaited<ReturnType<typeof caller>>>;

function artworkFields(item: { artwork?: string | null; artwork_color?: string | null }, inherited?: InheritedArtwork | null) {
  const own = knownArtworkId(item.artwork);
  return { artwork: own ?? inherited?.artwork ?? null, artworkColor: own ? item.artwork_color ?? null : inherited?.color ?? null };
}

/** A lesson of this academy (any year), or null. */
async function lessonRow(actor: Actor, academyId: string, lessonId: string) {
  const { data, error } = await actor.db.from("content_lessons")
    .select("id,state,version,published_version,published_revision,review_requested_at,created_by,program_id,draft")
    .eq("academy_id", academyId).eq("id", lessonId).maybeSingle();
  if (error) throw error;
  return data;
}

/** Camel-cases request keys recursively, the inverse of `snakeKeys`, for the stored lesson document. */
function camelKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelKeys);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), camelKeys(item)]));
  }
  return value;
}

/** Stable JSON for comparing a saved document with a replayed request. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(value);
}

/** Material counts of a document, for rows. */
function counts(document: ContentDocument) {
  const by = (kind: string) => document.items.filter((item) => item.kind === kind).length;
  return { videos: by("explanation"), documents: by("document"), assessments: by("assessment"), answers: by("answer") };
}

/** Permission hints only; every command is rechecked by the database. */
function lessonActions(lesson: { state: string; created_by: string; published_revision: number; version: number; published_version: number }, userId: string, manager: boolean, closed: boolean) {
  const edit = !closed && canEditLesson(lesson as Pick<ContentLesson, "created_by" | "published_revision" | "state">, userId, manager);
  return {
    edit,
    saveVersion: edit && !lesson.published_revision,
    submit: edit && !manager && lesson.state !== "archived",
    publish: !closed && manager && lesson.state !== "archived",
    schedule: !closed && manager && lesson.state !== "archived",
    requestChanges: !closed && manager,
    archive: !closed && manager && lesson.state !== "archived",
    restore: !closed && manager && lesson.state === "archived",
  };
}

const STATUS = z.enum(["draft", "review", "published", "archived", "all"]);

/**
 * GET /api/v1/academies/{academyId}/lessons?year=&status=&q=&level=&track= — the curriculum catalog of one academic
 * year (default: the newest open year): programs, sections and lessons in authored order with status, versions,
 * review, schedule (managers), labels and material counts. `status` filters like the web (`review` includes
 * published lessons awaiting review); `q` matches lesson and section names.
 */
export async function lessonsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const status = STATUS.safeParse(params.get("status") ?? "all");
  const year = params.get("year");
  const q = (params.get("q") ?? "").trim().toLocaleLowerCase();
  if (!status.success || (year !== null && !guid(year)) || q.length > 100) return apiError(context, "INVALID_REQUEST");
  if (!(await caller(context, academyId))) return apiError(context, "FORBIDDEN");
  let workspace;
  try {
    // Only the chosen year's programs, lessons, sections and placements (the web editor reads every year).
    workspace = await readContentWorkspace(academyId, context.authority, { year });
  } catch {
    return apiError(context, "INTERNAL");
  }
  const chosen = year ? workspace.years.find((y) => y.id === year) : workspace.years.find((y) => !y.closed_at) ?? workspace.years[0];
  if (year && !chosen) return apiError(context, "NOT_FOUND");
  const programs = workspace.programs.filter((p) => p.academic_year_id === chosen?.id
    && (!params.get("level") || p.level_id === params.get("level")) && (!params.get("track") || p.track_id === params.get("track")));
  const programIds = new Set(programs.map((p) => p.id));
  const trackName = (id: string | null) => (id ? workspace.trackYearLabels.find((l) => l.track_id === id && l.academic_year_id === chosen?.id)?.name
    ?? workspace.historicalTracks.find((t) => t.id === id)?.name ?? null : null);
  const sections = workspace.sections.filter((s) => programIds.has(s.program_id));
  const sectionNames = new Map(sections.map((s) => [s.id, s.name]));
  const placements = workspace.placements.filter((p) => programIds.has(p.program_id));
  const parentOf = new Map(placements.filter((p) => p.section_id).map((p) => [p.section_id!, p.parent_section_id]));
  const path = (sectionId: string | null) => {
    const names: string[] = [];
    for (let at = sectionId, guard = 0; at && guard < 50; at = parentOf.get(at) ?? null, guard++) names.unshift(sectionNames.get(at) ?? "");
    return names;
  };
  const placed = new Map(placements.filter((p) => p.lesson_id).map((p) => [p.lesson_id!, p]));
  const inherited = new Map<string, InheritedArtwork | null>();
  for (const program of programs) {
    const tree = buildCurriculum(program.id, placements, sections, workspace.lessons);
    for (const [id, art] of inheritedArtwork(tree, (key) => !!knownArtworkId(key))) inherited.set(id, art);
  }
  const lessons = workspace.lessons.filter((lesson) => programIds.has(lesson.program_id)).flatMap((lesson) => {
    const matches = status.data === "all" || (status.data === "review" ? isLessonInReview(lesson) : lesson.state === status.data);
    const place = placed.get(lesson.id);
    const sectionPath = path(place?.parent_section_id ?? null);
    if (!matches || (q && !lesson.draft.title.toLocaleLowerCase().includes(q) && !sectionPath.some((n) => n.toLocaleLowerCase().includes(q)))) return [];
    return [{
      id: lesson.id, title: lesson.draft.title, state: lesson.state, inReview: isLessonInReview(lesson), programId: lesson.program_id,
      ...artworkFields(lesson, inherited.get(lesson.id)),
      sectionId: place?.parent_section_id ?? null, sectionPath, position: place?.position ?? null, optionalReview: place?.optional_review ?? false,
      version: lesson.version, publishedVersion: lesson.published_version, publishedRevision: lesson.published_revision,
      changed: lesson.version !== lesson.published_version, plannedPublicationDate: lesson.planned_publication_date, updatedAt: lesson.updated_at,
      mine: lesson.created_by === workspace.userId, accessDays: lesson.draft.accessDays, material: counts(lesson.draft),
      labelIds: workspace.labelIds[lesson.id] ?? [], schedule: workspace.schedules[lesson.id] ?? null,
      actions: lessonActions(lesson, workspace.userId, workspace.manager, !!chosen?.closed_at),
    }];
  }).sort((a, b) => a.programId.localeCompare(b.programId) || (a.sectionPath.join("/")).localeCompare(b.sectionPath.join("/")) || (a.position ?? 1e9) - (b.position ?? 1e9));
  return apiJson(context, snakeKeys({
    years: workspace.years.map((y) => ({ id: y.id, startYear: y.start_year, closed: !!y.closed_at })),
    academicYear: chosen ? { id: chosen.id, startYear: chosen.start_year, closed: !!chosen.closed_at } : null,
    manager: workspace.manager,
    programs: programs.map((p) => ({ id: p.id, levelId: p.level_id, levelName: workspace.levelNames[p.level_id] ?? p.level_id, trackId: p.track_id, trackName: trackName(p.track_id) })),
    sections: sections.map((s) => ({ ...artworkFields(s), id: s.id, programId: s.program_id, name: s.name, requireLessonOrder: s.require_lesson_order, parentId: parentOf.get(s.id) ?? null, path: path(s.id) })),
    lessons,
  }));
}

const scopeBody = z.object({
  lesson_id: z.guid(), year_id: z.guid(), level_id: z.string().min(1).max(100), track_id: z.guid().nullable(), title: z.string().trim().min(1).max(200),
});

/**
 * POST /api/v1/academies/{academyId}/lessons — create a draft lesson (`create_content_lesson`, every staff role) in a
 * year/grade/track program with the client's `lesson_id`. A repeat of the same request (same id, by the same
 * person) answers the existing lesson instead of failing, so a lost response can be retried safely.
 */
export async function createLessonResponse(context: StaffApiContext, request: Request, academyId: string) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const body = scopeBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const input = body.data;
  const { error } = await actor.db.rpc("create_content_lesson", {
    p_academy_id: academyId, p_year_id: input.year_id, p_level_id: input.level_id, p_track_id: input.track_id as string, p_lesson_id: input.lesson_id, p_title: input.title,
  });
  if (error) {
    const existing = await lessonRow(actor, academyId, input.lesson_id).catch(() => null);
    if (existing && existing.created_by === actor.userId) return apiJson(context, snakeKeys({ id: existing.id, version: existing.version }), 200);
    return failure(context, error);
  }
  const created = await lessonRow(actor, academyId, input.lesson_id).catch(() => null);
  return apiJson(context, snakeKeys({ id: input.lesson_id, version: created?.version ?? 1 }), 201);
}

/**
 * GET /api/v1/academies/{academyId}/lessons/{lessonId} — the lesson: state, versions, review request, program, the
 * working draft document (materials in order), its registered uploads with processing state (attached or not, for
 * reattachment), feedback, published revisions and permission hints. Never signed media URLs.
 */
export async function lessonResponse(context: StaffApiContext, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  try {
    if (!(await lessonRow(actor, academyId, lessonId))) return apiError(context, "NOT_FOUND");
    const detail = await readContentLesson(academyId, lessonId, context.authority);
    const { lesson, program } = detail;
    const closed = !!(program as { academic_years?: { closed_at: string | null } | null }).academic_years?.closed_at;
    const attached = new Set(lesson.draft.items.flatMap((item) => (item.assetId ? [item.assetId] : [])));
    return apiJson(context, snakeKeys({
      id: lesson.id, state: lesson.state, inReview: isLessonInReview(lesson), reviewRequestedAt: lesson.review_requested_at,
      version: lesson.version, publishedVersion: lesson.published_version, publishedRevision: lesson.published_revision,
      changed: lesson.version !== lesson.published_version, plannedPublicationDate: lesson.planned_publication_date,
      createdAt: lesson.created_at, updatedAt: lesson.updated_at, mine: lesson.created_by === detail.userId,
      program: { id: program.id, academicYearId: program.academic_year_id, levelId: program.level_id, trackId: program.track_id, label: detail.programLabel, closed },
      ...artworkFields(lesson, detail.inheritedArtwork),
      draft: lesson.draft,
      assets: detail.assets.map((a) => ({
        id: a.id, kind: a.kind, name: a.name, mime: a.mime_type, status: a.deletion_token ? "deleting" : a.status,
        durationSeconds: a.duration_seconds, attached: attached.has(a.id), lessonId: a.lesson_id, createdAt: a.created_at,
      })),
      feedback: detail.feedback.map((f) => ({ id: f.id, body: f.body, authorId: f.author_id, createdAt: f.created_at })),
      revisions: detail.revisions.map((r) => ({ revision: r.revision, publishedAt: r.published_at, title: documentSchema.safeParse(r.document).data?.title ?? null })),
      labelIds: detail.labelIds,
      actions: lessonActions(lesson, detail.userId, detail.manager, closed),
    }));
  } catch {
    return apiError(context, "INTERNAL");
  }
}

/**
 * PATCH /api/v1/academies/{academyId}/lessons/{lessonId} — save the working draft (`save_content_lesson`) from the
 * `version` it was read at; a newer version is CONTENT_CONFLICT with the current version. Published snapshots are
 * untouched. A replay of a save that already landed (the next version holds the same document) answers success.
 */
export async function saveDraftResponse(context: StaffApiContext, request: Request, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const raw = await readJson(request) as { version?: unknown; document?: unknown } | null;
  const version = z.number().int().positive().safeParse(raw?.version);
  const document = documentSchema.safeParse(camelKeys(raw?.document));
  if (!version.success || !document.success) {
    return apiError(context, "INVALID_REQUEST", document.success ? undefined : { details: { fields: document.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } });
  }
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { error } = await actor.db.rpc("save_content_lesson", { p_academy_id: academyId, p_lesson_id: lessonId, p_version: version.data, p_document: document.data });
  const current = await lessonRow(actor, academyId, lessonId).catch(() => null);
  if (error) {
    if (error.message === "content_conflict" && current && current.version === version.data + 1
      && canonical(documentSchema.safeParse(current.draft).data) === canonical(document.data)) {
      return apiJson(context, snakeKeys({ id: lessonId, version: current.version, replayed: true }));
    }
    return failure(context, error, error.message === "content_conflict" && current ? { version: current.version } : undefined);
  }
  return apiJson(context, snakeKeys({ id: lessonId, version: current?.version ?? version.data + 1 }));
}

/** GET .../lessons/{lessonId}/history — stored drafts, saved versions and publications, newest first, with names. */
export async function lessonHistoryResponse(context: StaffApiContext, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  try {
    if (!(await lessonRow(actor, academyId, lessonId))) return apiError(context, "NOT_FOUND");
    const [history, types, fields] = await Promise.all([
      readLessonHistory(academyId, lessonId, context.authority),
      actor.db.from("content_types").select("id,name").eq("academy_id", academyId),
      actor.db.from("content_fields").select("id,name").eq("academy_id", academyId),
    ]);
    if (types.error || fields.error) return apiError(context, "INTERNAL");
    const title = (document: unknown) => documentSchema.safeParse(document).data?.title ?? null;
    const person = (by: { id: string; name: string | null } | null) => (by ? { id: by.id, name: by.name } : null);
    // The web's timeline: publications own the saves before them, with what changed. Avatars are short-lived signed URLs.
    const names = new Map([...types.data ?? [], ...fields.data ?? []].map((entry) => [entry.id, entry.name]));
    const entries = historyEntries(history.drafts, history.revisions, names).map((entry) => ({
      ...entry, creators: entry.creators.map((by) => (by ? { id: by.id, name: by.name, avatarUrl: by.avatarUrl ?? null } : null)),
    }));
    return apiJson(context, snakeKeys({
      drafts: history.drafts.map((d) => ({ kind: d.kind, at: d.at, by: person(d.by), title: title(d.document) })),
      revisions: history.revisions.map((r) => ({ revision: r.revision, at: r.at, by: person(r.by), savedAt: r.savedAt ?? null, title: title(r.document) })),
      entries,
    }));
  } catch {
    return apiError(context, "INTERNAL");
  }
}

const actionBody = z.object({
  action: z.enum(["submit", "publish", "archive", "restore", "feedback", "request_changes"]),
  version: z.number().int().positive(),
  feedback: z.string().max(5000).default(""),
});

/**
 * POST .../lessons/{lessonId}/actions — the lesson lifecycle (`change_content_lesson`): `submit` for review (authors),
 * `publish` now, `request_changes`, `feedback`, `archive` and `restore` (managers), from the `version` read. A
 * stale version is CONTENT_CONFLICT with the current state in `details`, so a retried action can be reconciled.
 */
export async function lessonActionResponse(context: StaffApiContext, request: Request, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const body = actionBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { action, version, feedback } = body.data;
  const { error } = await actor.db.rpc("change_content_lesson", { p_academy_id: academyId, p_lesson_id: lessonId, p_version: version, p_action: action, p_feedback: feedback });
  const current = await lessonRow(actor, academyId, lessonId).catch(() => null);
  const state = current && { version: current.version, state: current.state, publishedVersion: current.published_version, publishedRevision: current.published_revision, inReview: isLessonInReview(current as Pick<ContentLesson, "state" | "review_requested_at">) };
  if (error) return failure(context, error, error.message === "content_conflict" && state ? snakeKeys(state) : undefined);
  if (action === "publish") {
    afterResponse(() => import("@/modules/notifications/student-dispatch.server").then((m) => m.runStudentNotificationDispatch()));
  }
  return apiJson(context, snakeKeys({ id: lessonId, ...state }));
}

/**
 * POST .../lessons/{lessonId}/versions — save the working draft as a version (`save_content_draft_version`), the
 * step before first publication or a manager schedule. It changes neither the lesson version nor students' view.
 */
export async function saveVersionResponse(context: StaffApiContext, request: Request, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const body = z.object({ version: z.number().int().positive() }).safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { error } = await actor.db.rpc("save_content_draft_version", { p_academy_id: academyId, p_lesson_id: lessonId, p_version: body.data.version });
  return error ? failure(context, error) : apiJson(context, { saved: true });
}

/** GET .../lessons/{lessonId}/publication — managers: the schedule and whether a saved version can publish. */
export async function publicationResponse(context: StaffApiContext, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  if (!actor.manager) return apiError(context, "FORBIDDEN", { message: contentMessage("forbidden") });
  try {
    if (!(await lessonRow(actor, academyId, lessonId))) return apiError(context, "NOT_FOUND");
    return apiJson(context, snakeKeys(await readLessonPublication(academyId, lessonId, context.authority)));
  } catch {
    return apiError(context, "INTERNAL");
  }
}

const publicationBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("schedule"), date: z.string(), time: z.string(), generation: z.number().int().nonnegative() }),
  z.object({ action: z.literal("cancel"), generation: z.number().int().positive() }),
]);
const scheduleResult = z.object({ state: z.enum(["pending", "published", "cancelled", "stopped"]), generation: z.number().int(), scheduledFor: z.string() });

/**
 * POST .../lessons/{lessonId}/publication — managers: `schedule` the latest saved version at an academy-local date and
 * time (Cairo, as the web) or `cancel`, naming the schedule `generation` read; a changed schedule is
 * CONTENT_CONFLICT. Publication runs on the server's worker, not this request.
 */
export async function publicationCommandResponse(context: StaffApiContext, request: Request, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const body = publicationBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  let result;
  if (body.data.action === "schedule") {
    const at = academyInstant(body.data.date, body.data.time);
    if (!at) return apiError(context, "INVALID_REQUEST", { message: "That date or time doesn’t exist in Cairo time." });
    result = await actor.db.rpc("schedule_content_publication", { p_academy_id: academyId, p_lesson_id: lessonId, p_at: at, p_generation: body.data.generation });
  } else {
    result = await actor.db.rpc("cancel_content_publication", { p_academy_id: academyId, p_lesson_id: lessonId, p_generation: body.data.generation });
  }
  if (result.error) return failure(context, result.error);
  const parsed = scheduleResult.safeParse(result.data);
  return parsed.success ? apiJson(context, snakeKeys(parsed.data)) : apiError(context, "INTERNAL");
}

/** GET .../lessons/{lessonId}/assessment-options — existing assignments and exams that can attach to this lesson. */
export async function assessmentOptionsResponse(context: StaffApiContext, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  try {
    if (!(await lessonRow(actor, academyId, lessonId))) return apiError(context, "NOT_FOUND");
    return apiJson(context, { assessments: await readAssessmentOptions(academyId, lessonId, context.authority) });
  } catch {
    return apiError(context, "INTERNAL");
  }
}

const requirementOptions = z.object({
  types: z.array(z.object({ id: z.guid(), name: z.string() })),
  lessons: z.array(z.object({
    id: z.guid(), title: z.string(), assessments: z.array(z.object({ id: z.guid(), kind: z.enum(["assignment", "exam"]), title: z.string() })).nullable(),
  })),
});

/**
 * GET .../lessons/{lessonId}/requirement-options — the lesson settings choices the web editor offers: the academy's
 * coupon types for the lesson's year, prerequisite candidates (compatible lessons with their attachable
 * assignments/exams, from `get_content_requirement_options`, which applies the same-scope and cycle rules) and the
 * academy lesson types (retired ones included so a lesson still using one can keep or clear it). The chosen values
 * live in the working draft (`coupon_type_id`, `prerequisites`, `type_id`) and are saved and published with it.
 */
export async function requirementOptionsResponse(context: StaffApiContext, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  try {
    if (!(await lessonRow(actor, academyId, lessonId))) return apiError(context, "NOT_FOUND");
    const [options, types] = await Promise.all([
      actor.db.rpc("get_content_requirement_options", { p_academy_id: academyId, p_lesson_id: lessonId }),
      actor.db.from("content_types").select("id,name,retired_at").eq("academy_id", academyId).order("id"),
    ]);
    if (options.error) return failure(context, options.error);
    if (types.error) return apiError(context, "INTERNAL");
    const parsed = requirementOptions.safeParse(options.data);
    if (!parsed.success) return apiError(context, "INTERNAL");
    const lessonTypes = (types.data ?? []).map((t) => ({ id: t.id, name: t.name, retired: t.retired_at !== null }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
    return apiJson(context, snakeKeys({ couponTypes: parsed.data.types, lessonTypes, lessons: parsed.data.lessons }));
  } catch {
    return apiError(context, "INTERNAL");
  }
}

const uploadBody = z.object({
  asset_id: z.guid(), kind: z.enum(["video", "document"]), name: z.string().min(1).max(250), mime: z.string().max(150), size: z.number().int().positive().max(2 * 1024 ** 3),
});

/** Domain messages from `startUpload` that are the caller's to fix. */
const UPLOAD_MESSAGES = new Set(["Choose a supported document up to 25 MB.", "Choose a video file.", "This upload is being deleted.", "Upload unavailable. Retry it."]);
/** Video provider refusals that a retry cannot fix (missing or rejected Bunny Stream credentials): answered as
 * CONTENT_REJECTED with the message so clients stop instead of retrying. A transient provider error stays INTERNAL.
 */
const VIDEO_SETUP_MESSAGES = new Set([VIDEO_NOT_CONFIGURED]);

/**
 * POST .../lessons/{lessonId}/uploads — register (or resume) one upload with the client's `asset_id` under lesson
 * editing rights. A video answers presigned Bunny Stream TUS credentials (`method: "TUS"`, the TUS creation `url`
 * and the `headers` to send on every TUS request, valid until `expires_at`) or null once the provider already has
 * the bytes; a document answers a short-lived signed storage upload `url` for its private path, then
 * POST .../assets/{assetId} `{ "action": "complete" }`. Retrying with the same `asset_id` never uploads twice. The
 * URLs and headers are credentials: clients must not log them.
 */
export async function uploadResponse(context: StaffApiContext, request: Request, academyId: string, lessonId: string) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const body = uploadBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const input = body.data;
  try {
    const started = await startUpload({ academyId, lessonId, assetId: input.asset_id, name: input.name, mime: input.mime, size: input.size, kind: input.kind }, context.authority);
    if (input.kind === "video") {
      const ticket = started.upload;
      return apiJson(context, { asset_id: started.assetId, kind: "video", upload: ticket
        ? { method: "TUS", url: ticket.endpoint, headers: ticket.headers, expires_at: new Date(ticket.expiresAt * 1000).toISOString() } : null });
    }
    const signed = await actor.db.storage.from("content-documents").createSignedUploadUrl(started.path!);
    if (signed.error || !signed.data) return apiError(context, "INTERNAL");
    return apiJson(context, { asset_id: started.assetId, kind: "document", upload: { method: "PUT", url: signed.data.signedUrl } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (UPLOAD_MESSAGES.has(message) || VIDEO_SETUP_MESSAGES.has(message)) return apiError(context, "CONTENT_REJECTED", { message });
    if (message === contentMessage("forbidden")) return apiError(context, "FORBIDDEN", { message });
    if (message === contentMessage("year_closed")) return apiError(context, "YEAR_CLOSED", { message });
    if (message === contentMessage("archived")) return apiError(context, "CONTENT_ARCHIVED", { message });
    return apiError(context, "INTERNAL");
  }
}

/** GET .../assets/{assetId} — the upload's state (`uploading`, `processing`, `ready`, `failed`, `deleting`), synchronizing a pending video. */
export async function assetResponse(context: StaffApiContext, academyId: string, assetId: string) {
  if (!guid(academyId) || !guid(assetId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.from("content_assets").select("id,kind,name,lesson_id").eq("academy_id", academyId).eq("id", assetId).maybeSingle();
  if (error) return apiError(context, "INTERNAL");
  if (!data) return apiError(context, "NOT_FOUND");
  try {
    const status = await videoState(academyId, assetId, context.authority);
    return apiJson(context, { id: data.id, kind: data.kind, name: data.name, lesson_id: data.lesson_id, status });
  } catch {
    return apiError(context, "INTERNAL");
  }
}

/** POST .../assets/{assetId} `{ "action": "complete" }` — mark an uploaded document ready once its object exists (idempotent). */
export async function assetCommandResponse(context: StaffApiContext, request: Request, academyId: string, assetId: string) {
  if (!guid(academyId) || !guid(assetId)) return apiError(context, "NOT_FOUND");
  const body = z.object({ action: z.literal("complete") }).safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  if (!(await caller(context, academyId))) return apiError(context, "FORBIDDEN");
  try {
    await completeDocument(academyId, assetId, context.authority);
    return apiJson(context, { id: assetId, status: "ready" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === contentMessage("not_found") || message === contentMessage("invalid_asset")) return apiError(context, "NOT_FOUND");
    if (message === contentMessage("forbidden")) return apiError(context, "FORBIDDEN", { message });
    return apiError(context, "INTERNAL");
  }
}
