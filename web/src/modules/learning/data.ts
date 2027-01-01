import "@tanstack/react-start/server-only";

import { listMyAssignments } from "@/modules/assignments/server";
import { readCurriculumArtwork, readLessonCurriculum, type Curriculum } from "@/modules/content/server";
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
    // Skip academies whose access state already rules out learning/work reads instead of issuing doomed RPCs.
    if (academy.access && academy.access !== "active") return { academy, items: null, hasMore: false };
    const page = await read(academy.id, scope?.page ?? 1).catch(() => null);
    return { academy, items: page?.items ?? null, hasMore: page?.hasMore ?? false };
  }));
}

// shortcut: Home reads at most this many curriculum pages (100 lessons each) per academy; add a summary RPC if students hold more.
const HOME_LESSON_PAGES = 10;

/** Home's lessons: every held lesson (My lessons) across pages, without Show all's eligibility and Upcoming previews. */
export function readMyLessons(scope: Scope) {
  return perAcademy(scope, async (academyId) => {
    const lessons: Curriculum["lessons"] = [];
    let hasMore = true;
    for (let page = 0; hasMore && page < HOME_LESSON_PAGES; page++) {
      const result = await readLessonCurriculum({ academyId, page, search: "", scope: "mine" });
      lessons.push(...result.lessons);
      hasMore = result.hasMore;
    }
    const visibleLessons = lessons.filter(lesson => lesson.upcoming === null);
    const artwork = visibleLessons.some(lesson => !lesson.artworks?.[0])
      ? await readCurriculumArtwork({ academyId, scope: "mine" }).catch(() => null)
      : null;
    const academyArtwork = artwork?.academy ?? null;
    return { items: visibleLessons.map(lesson => ({ ...lesson, academyArtwork })), hasMore };
  });
}

/** A curriculum page with the tree's default: Continue and the opened paths, chosen once across academies. */
export type ShownCurriculum = Curriculum & { resumeId: string | null; expand: string[] };
/** One academy's curriculum; `curriculum` is null when it could not be read (`failed`) or the student cannot learn there now. */
export type AcademyCurriculum = { academy: StudentAcademyLink; curriculum: ShownCurriculum | null; failed: boolean };

const time = (at: string) => Date.parse(at);
/** The newest resume and the best spotlight (next upcoming, else newest publication) across academies. */
function defaults(curricula: (Curriculum | null)[]) {
  const reads = curricula.filter((curriculum): curriculum is Curriculum => curriculum !== null);
  const resume = reads.filter(read => read.resume).sort((a, b) => time(b.resume!.at) - time(a.resume!.at))[0];
  const rank = ({ spotlight }: Curriculum) => spotlight!.upcoming ? [0, time(spotlight!.at)] : [1, -time(spotlight!.at)];
  const spotlight = reads.filter(read => read.spotlight).sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1])[0];
  return (curriculum: Curriculum): ShownCurriculum => ({ ...curriculum,
    resumeId: curriculum === resume ? curriculum.resume!.id : null,
    expand: [...(curriculum === resume ? curriculum.resume!.expand : []), ...(curriculum === spotlight ? curriculum.spotlight!.expand : [])] });
}

/** My lessons (or Show all) in curriculum order, read per academy so one failure leaves the others usable. */
export async function readMyCurriculum(scope: Scope, search: string, all: boolean): Promise<AcademyCurriculum[]> {
  const academies = (await listMyStudentAcademies()).filter((academy) => !scope || academy.slug === scope.slug);
  const groups = await Promise.all(academies.map(async (academy) => {
    // The filter names academies the student cannot learn in now; they are not failures.
    if (academy.access && academy.access !== "active") return { academy, curriculum: null, failed: false };
    try {
      return { academy, curriculum: await readLessonCurriculum({ academyId: academy.id, scope: all ? "all" : "mine", search, page: (scope?.page ?? 1) - 1 }), failed: false };
    } catch (error) {
      console.error(error);
      return { academy, curriculum: null, failed: true };
    }
  }));
  const shown = defaults(groups.map(group => group.curriculum));
  return groups.map(group => ({ ...group, curriculum: group.curriculum && shown(group.curriculum) }));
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
