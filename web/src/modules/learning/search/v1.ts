import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";
import { listMyAssignments } from "@/modules/assignments/server";
import type { StudentAssignmentSummary } from "@/modules/assignments/student/types";
import {
  learningErrorCode,
  readCurriculumArtwork,
  readLessonCurriculum,
  type Curriculum,
} from "@/modules/content/server";
import { listMyExams, STUDENT_EXAM_PAGE_SIZE } from "@/modules/exams/server";
import type { StudentExamSummary } from "@/modules/exams/student/types";
import { searchStudentSharedNotes, type SharedNoteSearchItem } from "@/modules/notes/student.server";
import { readStudentAcademies, type StudentAcademyLink } from "@/modules/students/server";

import { artworkIndex, mergeCurriculum } from "../units";
import {
  projectStudentSearch,
  SEARCH_TYPES,
  type AcademySearchSource,
  type SearchType,
} from "./project";

/**
 * GET /api/v1/student/search?q=&academy_id=&type=all|lessons|work|notes
 *
 * Server-authoritative global search for the Edra Student app across authorized units, sections,
 * lessons, assignments, exams, and shared notes (announcements + explicitly shared academic notes).
 * Runs as the student bearer through the same caller-scoped database reads as Lessons, Work, and
 * Notifications, enforcing connected academy access, suspensions, publication, revocations, and
 * retraction.
 */

const READ = "GET, OPTIONS";
const MAX_LESSON_PAGES = 10;
const MAX_ASSIGNMENT_PAGES = 4;
const MAX_EXAM_PAGES = 5;

const querySchema = z
  .object({
    q: z.string().max(120).optional(),
    academy_id: z.guid().optional(),
    type: z.enum(SEARCH_TYPES).optional(),
  })
  .strict();

function hasDuplicateParams(searchParams: URLSearchParams): boolean {
  const seen = new Set<string>();
  for (const key of searchParams.keys()) {
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

async function readCurriculum(context: StaffApiContext, academyId: string, search: string) {
  const pages = async () => {
    const read: Curriculum[] = [];
    for (let page = 0; page < MAX_LESSON_PAGES; page += 1) {
      const result = await readLessonCurriculum({ academyId, scope: "mine", search, page }, context.authority);
      read.push(result);
      if (!result.hasMore) return mergeCurriculum(read, false);
    }
    return mergeCurriculum(read, true);
  };
  if (search) {
    // Active search pushes matching into SQL; skip artwork fetch entirely when no lessons match.
    const curriculum = await pages();
    const artwork = curriculum.lessons.length > 0
      ? await readCurriculumArtwork({ academyId, scope: "mine" }, context.authority).catch((error) => {
          if (learningErrorCode(error) !== "student_unavailable") console.error(error);
          return null;
        })
      : null;
    return { curriculum, art: artworkIndex(artwork), truncated: curriculum.truncated };
  }
  const [curriculum, artwork] = await Promise.all([
    pages(),
    readCurriculumArtwork({ academyId, scope: "mine" }, context.authority).catch((error) => {
      if (learningErrorCode(error) !== "student_unavailable") console.error(error);
      return null;
    }),
  ]);
  return { curriculum, art: artworkIndex(artwork), truncated: curriculum.truncated };
}

async function readAssignments(context: StaffApiContext, academyId: string, search: string): Promise<{ items: StudentAssignmentSummary[]; truncated: boolean; unavailable: boolean }> {
  const items: StudentAssignmentSummary[] = [];
  for (let page = 1; page <= MAX_ASSIGNMENT_PAGES; page += 1) {
    const res = await listMyAssignments({ academyId, page, search }, context.authority);
    if (!res.ok) {
      if (res.code === "student_unavailable") return { items: [], truncated: false, unavailable: true };
      throw new Error(res.message);
    }
    items.push(...res.data.items);
    if (!res.data.hasMore) return { items, truncated: false, unavailable: false };
  }
  return { items, truncated: true, unavailable: false };
}

async function readExams(context: StaffApiContext, academyId: string): Promise<{ items: StudentExamSummary[]; truncated: boolean; unavailable: boolean }> {
  const items: StudentExamSummary[] = [];
  for (let page = 1; page <= MAX_EXAM_PAGES; page += 1) {
    const res = await listMyExams({ academyId, page }, context.authority);
    if (!res.ok) {
      if (res.code === "student_link_unavailable" || res.code === "year_unavailable") {
        return { items: [], truncated: false, unavailable: true };
      }
      throw new Error(res.message);
    }
    items.push(...res.data.items);
    if (res.data.total <= page * STUDENT_EXAM_PAGE_SIZE) return { items, truncated: false, unavailable: false };
  }
  return { items, truncated: true, unavailable: false };
}

export const search = {
  GET: (request: Request) =>
    withStudentApi(request, READ, "read", async (context: StaffApiContext) => {
      const url = new URL(request.url);
      if (hasDuplicateParams(url.searchParams)) return apiError(context, "INVALID_REQUEST");
      const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
      if (!parsed.success) return apiError(context, "INVALID_REQUEST");

      const query = (parsed.data.q ?? "").trim();
      const selectedAcademyId = parsed.data.academy_id ?? null;
      const type: SearchType = parsed.data.type ?? "all";
      const isInitial = query.length === 0;

      let academies: StudentAcademyLink[];
      try {
        academies = await readStudentAcademies(context.authority.db);
      } catch {
        return apiError(context, "SERVICE_UNAVAILABLE");
      }

      const scoped = selectedAcademyId ? academies.filter((a) => a.id === selectedAcademyId) : academies;
      if (selectedAcademyId && scoped.length === 0) return apiError(context, "NOT_FOUND");

      const needLessons = isInitial || type === "all" || type === "lessons";
      const needWork = isInitial || type === "all" || type === "work";
      const needNotes = isInitial || type === "all" || type === "notes";

      let truncated = false;
      const sources: AcademySearchSource[] = [];
      const [academyStatuses, sharedNotesRead] = await Promise.all([
        Promise.all(
          scoped.map(async (academy) => {
            const base = { id: academy.id, name: academy.name, slug: academy.slug, access: academy.access };
            if (academy.access !== "active") {
              return { ...base, status: "unavailable" as const };
            }
            let failed = false;
            let unavailable = false;

            const [curriculumRead, assignmentsRead, examsRead] = await Promise.all([
              needLessons
                ? readCurriculum(context, academy.id, query)
                    .then((res) => {
                      if (res.truncated) truncated = true;
                      return res;
                    })
                    .catch((error) => {
                      if (learningErrorCode(error) === "student_unavailable") unavailable = true;
                      else {
                        console.error(error);
                        failed = true;
                      }
                      return null;
                    })
                : Promise.resolve(null),
              needWork
                ? readAssignments(context, academy.id, query)
                    .then((res) => {
                      if (res.unavailable) {
                        unavailable = true;
                        return null;
                      }
                      if (res.truncated) truncated = true;
                      return res;
                    })
                    .catch((error) => {
                      console.error(error);
                      failed = true;
                      return null;
                    })
                : Promise.resolve(null),
              needWork
                ? readExams(context, academy.id)
                    .then((res) => {
                      if (res.unavailable) {
                        unavailable = true;
                        return null;
                      }
                      if (res.truncated) truncated = true;
                      return res;
                    })
                    .catch((error) => {
                      console.error(error);
                      failed = true;
                      return null;
                    })
                : Promise.resolve(null),
            ]);

            if (unavailable && !curriculumRead && !assignmentsRead && !examsRead) {
              return { ...base, status: "unavailable" as const };
            }

            sources.push({
              academyId: academy.id,
              academyName: academy.name,
              curriculum: curriculumRead?.curriculum ?? null,
              art: curriculumRead?.art ?? null,
              assignments: assignmentsRead?.items ?? null,
              exams: examsRead?.items ?? null,
            });

            return { ...base, status: failed ? ("failed" as const) : ("ok" as const) };
          }),
        ),
        needNotes
          ? searchStudentSharedNotes(context.authority, {
              academyId: selectedAcademyId,
              query,
            })
          : Promise.resolve(null),
      ]);

      const projected = projectStudentSearch(sources, query, type);
      const notes: SharedNoteSearchItem[] =
        !isInitial && sharedNotesRead?.ok ? sharedNotesRead.data.items : [];
      const authorized = projected.authorized
        ? {
            ...projected.authorized,
            announcements: sharedNotesRead?.ok ? sharedNotesRead.data.authorizedAnnouncements : [],
            academicNotes: sharedNotesRead?.ok ? sharedNotesRead.data.authorizedAcademicNotes : [],
          }
        : null;

      return apiJson(
        context,
        snakeKeys({
          query,
          scope: { academyId: selectedAcademyId, type },
          academies: academyStatuses,
          lessons: projected.lessons,
          work: projected.work,
          notes,
          recentUnits: projected.recentUnits,
          authorized,
          truncated,
        }),
      );
    }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
