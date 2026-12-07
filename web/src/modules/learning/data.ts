import "@tanstack/react-start/server-only";

import { listMyAssignments } from "@/modules/assignments/server";
import { readLearningList } from "@/modules/content/server";
import { listMyExams, STUDENT_EXAM_PAGE_SIZE } from "@/modules/exams/server";
import { listMyStudentAcademies, type StudentAcademyLink } from "@/modules/students/server";
import type { StudentLessonField } from "@/modules/content/server";
import { isFieldGroup, type FieldFilters, type Scope } from "./params";
import { StudentUnavailable } from "./records";

export type { Scope } from "./params";

/** One academy's page of a list; `items` is null when that academy could not be read. */
export type AcademyItems<T> = { academy: StudentAcademyLink; items: T[] | null; hasMore: boolean; fields?: StudentLessonField[] };

// shortcut: unscoped reads take the first page per academy only; add a cross-academy RPC when students outgrow it.
async function perAcademy<T>(scope: Scope, read: (academyId: string, page: number) => Promise<{ items: T[]; hasMore: boolean; fields?: StudentLessonField[] } | null>, only = scope?.slug): Promise<AcademyItems<T>[]> {
  const academies = (await listMyStudentAcademies()).filter((academy) => !only || academy.slug === only);
  return Promise.all(academies.map(async (academy) => {
    // A suspended or pending academy refuses the read; the others still show.
    const page = await read(academy.id, scope?.page ?? 1).catch(() => null);
    return { academy, items: page?.items ?? null, hasMore: page?.hasMore ?? false, fields: page?.fields };
  }));
}

/** Lesson field filters and grouping apply to one selected academy only; the all-academies view ignores them. */
export function readMyLessons(scope: Scope, search = "", { started = false, fields = [], group }: { started?: boolean; fields?: FieldFilters; group?: string } = {}) {
  return perAcademy(scope, async (academyId, page) => {
    const result = await readLearningList({ academyId, search, page: page - 1, scope: started ? "courses" : "discover",
      ...(scope && { fields, groupByField: !!group && isFieldGroup(group) }) });
    return { items: result.page.lessons, hasMore: result.page.hasMore, fields: result.page.fields };
  });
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

/** The read time, taken with the data so every card on a page counts down from one clock. */
export async function readNow() {
  return Date.now();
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
