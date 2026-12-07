import "@tanstack/react-start/server-only";

import { listMyAssignments } from "@/modules/assignments/server";
import { readLessonCurriculum, type Curriculum } from "@/modules/content/server";
import { listMyExams, STUDENT_EXAM_PAGE_SIZE } from "@/modules/exams/server";
import { listMyStudentAcademies, type StudentAcademyLink } from "@/modules/students/server";
import type { Scope } from "./params";
import { StudentUnavailable } from "./records";

export type { Scope } from "./params";

/** One academy's page of a list; `items` is null when that academy could not be read. */
export type AcademyItems<T> = { academy: StudentAcademyLink; items: T[] | null; hasMore: boolean };

// shortcut: unscoped reads take the first page per academy only; add a cross-academy RPC when students outgrow it.
async function perAcademy<T>(scope: Scope, read: (academyId: string, page: number) => Promise<{ items: T[]; hasMore: boolean } | null>, only = scope?.slug): Promise<AcademyItems<T>[]> {
  const academies = (await listMyStudentAcademies()).filter((academy) => !only || academy.slug === only);
  return Promise.all(academies.map(async (academy) => {
    // A suspended or pending academy refuses the read; the others still show.
    const page = await read(academy.id, scope?.page ?? 1).catch(() => null);
    return { academy, items: page?.items ?? null, hasMore: page?.hasMore ?? false };
  }));
}

/** Home uses the same published lesson eligibility as the curriculum. */
export function readMyLessons(scope: Scope) {
  return perAcademy(scope, async (academyId, page) => {
    const result = await readLessonCurriculum({ academyId, page: page - 1, search: "", scope: "all" });
    return { items: result.lessons.filter(lesson => lesson.upcoming === null), hasMore: result.hasMore };
  });
}

/** One academy's curriculum; `curriculum` is null when it could not be read (`failed`) or the student cannot learn there now. */
export type AcademyCurriculum = { academy: StudentAcademyLink; curriculum: Curriculum | null; failed: boolean };

/** My lessons (or Show all) in curriculum order, read per academy so one failure leaves the others usable. */
export async function readMyCurriculum(scope: Scope, search: string, all: boolean): Promise<AcademyCurriculum[]> {
  const academies = (await listMyStudentAcademies()).filter((academy) => !scope || academy.slug === scope.slug);
  return Promise.all(academies.map(async (academy) => {
    // The filter names academies the student cannot learn in now; they are not failures.
    if (academy.access && academy.access !== "active") return { academy, curriculum: null, failed: false };
    try {
      return { academy, curriculum: await readLessonCurriculum({ academyId: academy.id, scope: all ? "all" : "mine", search, page: (scope?.page ?? 1) - 1 }), failed: false };
    } catch (error) {
      console.error(error);
      return { academy, curriculum: null, failed: true };
    }
  }));
}

export function readMyAssignments(scope: Scope, lessonId?: string) {
  return perAcademy(scope, async (academyId, page) => {
    const result = await listMyAssignments({ academyId, page, search: "", lessonId });
    return result.ok ? { items: result.data.items, hasMore: result.data.hasMore } : null;
  });
}

export function readMyExams(scope: Scope) {
  return perAcademy(scope, async (academyId, page) => {
    const result = await listMyExams({ academyId, page });
    return result.ok ? { items: result.data.items, hasMore: result.data.total > page * STUDENT_EXAM_PAGE_SIZE } : null;
  });
}

/** One academy's read: `data` is null when the student has no usable record there; `failed` marks any other error. */
export type AcademyRead<T> = { academy: StudentAcademyLink; data: T | null; failed: boolean };

/** Reads each connected academy, or the one named, independently so one failure leaves the others usable. */
export async function eachAcademy<T>(slug: string | undefined, read: (academy: StudentAcademyLink) => Promise<T>, include: (academy: StudentAcademyLink) => boolean = () => true): Promise<AcademyRead<T>[]> {
  const academies = (await listMyStudentAcademies()).filter((academy) => (!slug || academy.slug === slug) && include(academy));
  return Promise.all(academies.map(async (academy) => {
    try {
      return { academy, data: await read(academy), failed: false };
    } catch (error) {
      if (error instanceof StudentUnavailable) return { academy, data: null, failed: false };
      console.error(error);
      return { academy, data: null, failed: true };
    }
  }));
}
