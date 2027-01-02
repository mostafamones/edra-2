import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";
import {
  learningErrorCode, readCurriculumArtwork, readLearningLesson, readLessonCurriculum, readLessonPlace, type Curriculum,
} from "@/modules/content/server";
import { readStudentAcademies, type StudentAcademyLink } from "@/modules/students/server";

import { artworkIndex, buildLibrary, buildUnit, lessonState, mergeCurriculum, type MergedCurriculum } from "./units";

/**
 * Student lesson library, unit page and lesson detail for native clients (`/api/v1/student/lessons`,
 * `/api/v1/student/academies/{academyId}/units/{unitId}`, `/api/v1/student/academies/{academyId}/lessons/{lessonId}`),
 * documented in docs/api/student-lessons.openapi.yaml. Every read runs as the bearer through the same database
 * reads as the student web portal (`list_my_lesson_curriculum`, `list_my_curriculum_artwork`,
 * `get_my_content_lesson`, `get_my_lesson_place`), which derive the student and annual record from the session and
 * apply the open started year, suspension, publication, audience eligibility and Show all before projecting.
 * Read only: no playback credentials, document links, progress writes, coupons or extensions.
 */

const READ = "GET, OPTIONS";
/** Pages of 100 lessons read per academy; a larger curriculum is flagged `truncated`. */
const MAX_PAGES = 20;

type Scope = "mine" | "all";
const scopeOf = (url: URL): Scope | null => {
  const show = url.searchParams.get("show");
  return show === null || show === "mine" ? "mine" : show === "all" ? "all" : null;
};
const guid = z.guid();

/** One academy's full curriculum and artwork. Artwork is decorative: its failure leaves the curriculum usable. */
async function readAcademyCurriculum(context: StaffApiContext, academyId: string, scope: Scope) {
  const pages = async () => {
    const read: Curriculum[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await readLessonCurriculum({ academyId, scope, search: "", page }, context.authority);
      read.push(result);
      if (!result.hasMore) return mergeCurriculum(read, false);
    }
    return mergeCurriculum(read, true);
  };
  const [curriculum, artwork] = await Promise.all([
    pages(),
    readCurriculumArtwork({ academyId, scope }, context.authority).catch((error) => {
      if (learningErrorCode(error) !== "student_unavailable") console.error(error);
      return null;
    }),
  ]);
  return { curriculum, art: artworkIndex(artwork) };
}

const academyBody = (academy: StudentAcademyLink) => ({ id: academy.id, name: academy.name, slug: academy.slug, access: academy.access });

/** The connected academy for a path id, or the response refusing it. */
export async function connectedAcademy(context: StaffApiContext, academyId: string): Promise<StudentAcademyLink | Response> {
  if (!guid.safeParse(academyId).success) return apiError(context, "NOT_FOUND");
  let academies: StudentAcademyLink[];
  try {
    academies = await readStudentAcademies(context.authority.db);
  } catch {
    return apiError(context, "SERVICE_UNAVAILABLE");
  }
  const academy = academies.find((item) => item.id === academyId);
  if (!academy) return apiError(context, "NOT_FOUND");
  if (academy.access !== "active") return apiError(context, "LEARNING_UNAVAILABLE", { details: { reason: academy.access } });
  return academy;
}

/** Maps a database refusal of a learning read; anything unexpected is a retryable outage. */
function readFailure(context: StaffApiContext, error: unknown) {
  const code = learningErrorCode(error);
  if (code === "student_unavailable") return apiError(context, "LEARNING_UNAVAILABLE", { details: { reason: "unavailable" } });
  if (code === "content_unavailable" || code === "not_found" || code === "forbidden") return apiError(context, "NOT_FOUND");
  console.error(error);
  return apiError(context, "SERVICE_UNAVAILABLE");
}

/**
 * GET /api/v1/student/lessons?show=mine|all&academy_id= — units and root lessons per connected academy, in
 * authored order. Each academy is read independently: one that cannot learn now or fails to load is reported
 * with its status while the others stay usable.
 */
export const library = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const url = new URL(request.url);
    const scope = scopeOf(url);
    const only = url.searchParams.get("academy_id");
    if (!scope || (only !== null && !guid.safeParse(only).success)) return apiError(context, "INVALID_REQUEST");
    let academies: StudentAcademyLink[];
    try {
      academies = await readStudentAcademies(context.authority.db);
    } catch {
      return apiError(context, "SERVICE_UNAVAILABLE");
    }
    const shown = only ? academies.filter((academy) => academy.id === only) : academies;
    if (only && shown.length === 0) return apiError(context, "NOT_FOUND");
    const groups = await Promise.all(shown.map(async (academy) => {
      const empty = { ...academyBody(academy), artwork: null, truncated: false, entries: [] };
      if (academy.access !== "active") return { ...empty, status: "unavailable" as const };
      try {
        const { curriculum, art } = await readAcademyCurriculum(context, academy.id, scope);
        return { ...academyBody(academy), status: "ok" as const, artwork: art.academy, truncated: curriculum.truncated, entries: buildLibrary(curriculum, art) };
      } catch (error) {
        if (learningErrorCode(error) === "student_unavailable") return { ...empty, status: "unavailable" as const };
        console.error(error);
        return { ...empty, status: "failed" as const };
      }
    }));
    return apiJson(context, snakeKeys({ scope, academies: groups }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** One unit's curriculum + artwork. Prefers targeted `get_my_curriculum_unit` RPC, falling back to full scan if un-migrated. */
async function readAcademyUnitCurriculum(context: StaffApiContext, academyId: string, unitId: string, scope: Scope) {
  const unitCurriculum = async (): Promise<MergedCurriculum> => {
    const rpc = await (context.authority.db as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
    }).rpc("get_my_curriculum_unit", { p_academy_id: academyId, p_unit_id: unitId, p_scope: scope });
    if (!rpc.error && rpc.data) {
      const { curriculumSchema } = await import("@/modules/content/access/types");
      return mergeCurriculum([curriculumSchema.parse(rpc.data)], false);
    }
    if (rpc.error && rpc.error.code !== "PGRST202") {
      const { learningError } = await import("@/modules/content/access/types");
      learningError(rpc.error);
    }
    const read: Curriculum[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await readLessonCurriculum({ academyId, scope, search: "", page }, context.authority);
      read.push(result);
      if (!result.hasMore) return mergeCurriculum(read, false);
    }
    return mergeCurriculum(read, true);
  };
  const [curriculum, artwork] = await Promise.all([
    unitCurriculum(),
    readCurriculumArtwork({ academyId, scope }, context.authority).catch((error) => {
      if (learningErrorCode(error) !== "student_unavailable") console.error(error);
      return null;
    }),
  ]);
  return { curriculum, art: artworkIndex(artwork) };
}

/**
 * GET /api/v1/student/academies/{academyId}/units/{unitId}?show=mine|all — one unit's banner, progress, nested
 * sections and lesson states. A unit with no lesson visible in the scope answers 404 like an unknown id.
 */
export const unit = {
  GET: (request: Request, params: { academyId: string; unitId: string }) => withStudentApi(request, READ, "read", async (context) => {
    const scope = scopeOf(new URL(request.url));
    if (!scope) return apiError(context, "INVALID_REQUEST");
    const academy = await connectedAcademy(context, params.academyId);
    if (academy instanceof Response) return academy;
    if (!guid.safeParse(params.unitId).success) return apiError(context, "NOT_FOUND");
    let read: { curriculum: MergedCurriculum; art: ReturnType<typeof artworkIndex> };
    try {
      read = await readAcademyUnitCurriculum(context, academy.id, params.unitId, scope);
    } catch (error) {
      return readFailure(context, error);
    }
    const page = buildUnit(read.curriculum, read.art, params.unitId);
    if (!page) return apiError(context, read.curriculum.truncated ? "SERVICE_UNAVAILABLE" : "NOT_FOUND");
    return apiJson(context, snakeKeys({
      scope, academy: { ...academyBody(academy), artwork: read.art.academy }, truncated: read.curriculum.truncated, ...page,
    }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/**
 * GET /api/v1/student/academies/{academyId}/lessons/{lessonId} — a visible published lesson's access, prerequisites,
 * ordered material and related work metadata, progress and place. Never returns playback ids, storage paths or
 * signed links: playback and document authorization are separate operations.
 */
export const lesson = {
  GET: (request: Request, params: { academyId: string; lessonId: string }) => withStudentApi(request, READ, "read", async (context) => {
    const academy = await connectedAcademy(context, params.academyId);
    if (academy instanceof Response) return academy;
    if (!guid.safeParse(params.lessonId).success) return apiError(context, "NOT_FOUND");
    const input = { academyId: academy.id, lessonId: params.lessonId };
    let read: [Awaited<ReturnType<typeof readLearningLesson>>, Awaited<ReturnType<typeof readLessonPlace>>, Awaited<ReturnType<typeof readCurriculumArtwork>> | null];
    try {
      // A foreign track can look like a blocked academy to the detail RPC. Establish visibility first.
      const visiblePlace = await readLessonPlace(input, context.authority);
      const [lessonRead, artwork] = await Promise.all([
        readLearningLesson(input, context.authority),
        readCurriculumArtwork({ academyId: academy.id, scope: "mine" }, context.authority).catch(() => null),
      ]);
      read = [lessonRead, visiblePlace, artwork];
    } catch (error) {
      return readFailure(context, error);
    }
    const [{ lesson: detail }, place, curriculumArtwork] = read;
    const artwork = artworkIndex(curriculumArtwork).lessons.get(params.lessonId) ?? artworkIndex(curriculumArtwork).academy;
    const { state, lockReason } = lessonState({ upcoming: null, access: detail.access, progress: detail.progress, blocker: place.blocker });
    const progressOf = new Map(detail.progress?.items.map((item) => [item.itemId, item]) ?? []);
    const blocker = lockReason === "lesson_order" && place.blocker
      ? ("lessonId" in place.blocker ? { lessonId: place.blocker.lessonId, title: place.blocker.title } : { lessonId: null, title: null }) : null;
    return apiJson(context, snakeKeys({
      academy: academyBody(academy),
      lesson: {
        id: detail.id, title: detail.title, description: detail.description, artwork, state, lockReason, blocker,
        access: { status: detail.access.status, expiresAt: detail.access.expiresAt }, accessDays: detail.accessDays,
        extensionAvailable: detail.extensionAvailable, couponType: detail.couponType ?? null,
        prerequisitesMet: detail.prerequisitesMet,
        prerequisites: detail.prerequisites.map((item) => ({
          kind: item.kind, lessonId: item.lessonId, lessonTitle: item.lessonTitle, assessmentId: item.assessmentId, title: item.title, satisfied: item.submitted,
        })),
        progress: detail.progress ? { completed: detail.progress.completed, total: detail.progress.total } : null,
        items: detail.items.map((item) => {
          const progress = progressOf.get(item.id);
          return {
            id: item.id, kind: item.kind, title: item.title, available: item.available,
            assessmentKind: item.kind === "assessment" || item.kind === "answer" ? item.assessmentKind : null,
            assessmentId: item.kind === "assessment" || item.kind === "answer" ? item.assessmentId ?? null : null,
            progress: progress ? {
              completed: progress.completed, watchedSeconds: progress.watchedSeconds ?? null,
              durationSeconds: progress.durationSeconds ?? null, positionSeconds: progress.positionSeconds ?? null,
            } : null,
          };
        }),
      },
      place: { path: place.path.map((section) => ({ id: section.id, title: section.name })), next: place.next },
    }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
