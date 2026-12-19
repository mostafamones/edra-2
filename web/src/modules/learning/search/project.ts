import type { StudentAssignmentSummary } from "@/modules/assignments/student/types";
import type { CurriculumLesson } from "@/modules/content/server";
import type { StudentExamSummary } from "@/modules/exams/student/types";

import {
  lessonComplete,
  lessonState,
  type Artwork,
  type ArtworkIndex,
  type LessonState,
  type LockReason,
  type MergedCurriculum,
} from "../units";

export const SEARCH_TYPES = ["all", "lessons", "work", "notes"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export type SearchUnitResult = {
  kind: "unit";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  artwork: Artwork;
  completedCount: number;
  totalCount: number;
};

export type SearchSectionResult = {
  kind: "section";
  id: string;
  unitId: string;
  unitTitle: string;
  academyId: string;
  academyName: string;
  title: string;
  artwork: Artwork;
};

export type SearchLessonResult = {
  kind: "lesson";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  unitId: string | null;
  unitTitle: string | null;
  sectionId: string | null;
  sectionTitle: string | null;
  state: LessonState;
  lockReason: LockReason | null;
  openable: boolean;
  artwork: Artwork;
};

export type SearchLearningResult = SearchUnitResult | SearchSectionResult | SearchLessonResult;

export type SearchAssignmentResult = {
  kind: "assignment";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  dueAt: string | null;
  submitted: boolean;
  blockedReason: string | null;
  lessonTitle: string | null;
};

export type SearchExamResult = {
  kind: "exam";
  id: string;
  academyId: string;
  academyName: string;
  title: string;
  opensAt: string | null;
  closesAt: string | null;
  phase: string;
  action: string;
};

export type SearchWorkResult = SearchAssignmentResult | SearchExamResult;

export type RecentUnit = {
  unitId: string;
  academyId: string;
  academyName: string;
  title: string;
  artwork: Artwork;
  completedCount: number;
  totalCount: number;
};

export type AuthorizedSearchIndex = {
  units: string[];
  lessons: string[];
  assignments: string[];
  exams: string[];
  announcements: string[];
  academicNotes: string[];
};

export type AcademySearchSource = {
  academyId: string;
  academyName: string;
  curriculum: MergedCurriculum | null;
  art: ArtworkIndex | null;
  assignments: readonly StudentAssignmentSummary[] | null;
  exams: readonly StudentExamSummary[] | null;
};

const MAX_RECENT_UNITS = 6;
const MAX_LESSONS_RESULTS = 60;
const MAX_WORK_RESULTS = 60;

function matchesQuery(text: string, needle: string): boolean {
  return text.toLowerCase().includes(needle);
}

function matchRank(text: string, needle: string): number {
  const lower = text.toLowerCase();
  if (lower === needle) return 0;
  if (lower.startsWith(needle)) return 1;
  return 2;
}

function lessonArtwork(lesson: CurriculumLesson, art: ArtworkIndex | null): Artwork {
  if (!art) return null;
  const own = art.lessons.get(lesson.id);
  if (own) return own;
  return [...lesson.path].reverse().map((section) => art.sections.get(section.id)).find(Boolean) ?? null;
}

/**
 * Projects server-authorized curricula, assignments and exams into deduplicated global search results,
 * recent units and an authorized-item index for recently viewed filtering. Notes are intentionally excluded.
 */
export function projectStudentSearch(
  sources: readonly AcademySearchSource[],
  rawQuery: string,
  type: SearchType,
): {
  lessons: SearchLearningResult[];
  work: SearchWorkResult[];
  recentUnits: RecentUnit[];
  authorized: AuthorizedSearchIndex | null;
} {
  const query = rawQuery.trim();
  const needle = query.toLowerCase();
  const isInitial = needle.length === 0;

  const includeLessons = type === "all" || type === "lessons";
  const includeWork = type === "all" || type === "work";

  const unitResults: SearchUnitResult[] = [];
  const sectionResults: SearchSectionResult[] = [];
  const lessonResults: SearchLessonResult[] = [];
  const workResults: SearchWorkResult[] = [];

  const recentCandidates: { unit: RecentUnit; priority: number; order: number }[] = [];
  let candidateOrder = 0;

  const authUnits = new Set<string>();
  const authLessons = new Set<string>();
  const authAssignments = new Set<string>();
  const authExams = new Set<string>();

  for (const source of sources) {
    const { academyId, academyName, curriculum, art, assignments, exams } = source;

    if (curriculum) {
      // Collect units once per (academyId, unitId) and nested sections once per (academyId, unitId, sectionId).
      const units = new Map<string, { id: string; title: string; lessons: CurriculumLesson[]; hasResume: boolean }>();
      const sections = new Map<string, { id: string; unitId: string; unitTitle: string; title: string }>();

      for (const lesson of curriculum.lessons) {
        const top = lesson.path[0];
        if (top) {
          let entry = units.get(top.id);
          if (!entry) {
            entry = { id: top.id, title: top.name, lessons: [], hasResume: false };
            units.set(top.id, entry);
          }
          entry.lessons.push(lesson);
          if (curriculum.resumeId === lesson.id) entry.hasResume = true;

          for (let i = 1; i < lesson.path.length; i += 1) {
            const sec = lesson.path[i]!;
            const secKey = `${top.id}:${sec.id}`;
            if (!sections.has(secKey)) {
              sections.set(secKey, { id: sec.id, unitId: top.id, unitTitle: top.name, title: sec.name });
            }
          }
        }

        const { state, lockReason } = lessonState(lesson);
        if (isInitial) {
          if (state !== "revoked") {
            authLessons.add(`${academyId}:${lesson.id}`);
          }
        } else if (includeLessons && matchesQuery(lesson.title, needle)) {
          const parentSection = lesson.path.length > 1 ? lesson.path[lesson.path.length - 1]! : null;
          lessonResults.push({
            kind: "lesson",
            id: lesson.id,
            academyId,
            academyName,
            title: lesson.title,
            unitId: top?.id ?? null,
            unitTitle: top?.name ?? null,
            sectionId: parentSection?.id ?? null,
            sectionTitle: parentSection?.name ?? null,
            state,
            lockReason,
            openable: state !== "upcoming",
            artwork: lessonArtwork(lesson, art),
          });
        }
      }

      for (const unit of units.values()) {
        const published = unit.lessons.filter((l) => l.upcoming === null);
        const completedCount = published.filter((l) => lessonComplete(l.progress)).length;
        const totalCount = published.length;
        const artwork = art?.sections.get(unit.id) ?? null;

        if (isInitial) {
          authUnits.add(`${academyId}:${unit.id}`);
          const hasProgress = unit.lessons.some((l) =>
            l.upcoming === null && (lessonComplete(l.progress) || (l.progress?.items.some((item) => item.completed || (item.watchedSeconds ?? 0) > 0) ?? false)),
          );
          const priority = unit.hasResume ? 0 : hasProgress ? 1 : 2;
          recentCandidates.push({
            unit: { unitId: unit.id, academyId, academyName, title: unit.title, artwork, completedCount, totalCount },
            priority,
            order: candidateOrder++,
          });
        } else if (includeLessons && matchesQuery(unit.title, needle)) {
          unitResults.push({
            kind: "unit",
            id: unit.id,
            academyId,
            academyName,
            title: unit.title,
            artwork,
            completedCount,
            totalCount,
          });
        }
      }

      if (!isInitial && includeLessons) {
        for (const section of sections.values()) {
          if (matchesQuery(section.title, needle)) {
            sectionResults.push({
              kind: "section",
              id: section.id,
              unitId: section.unitId,
              unitTitle: section.unitTitle,
              academyId,
              academyName,
              title: section.title,
              artwork: art?.sections.get(section.id) ?? art?.sections.get(section.unitId) ?? null,
            });
          }
        }
      }
    }

    if (assignments) {
      for (const item of assignments) {
        if (isInitial) {
          authAssignments.add(`${academyId}:${item.id}`);
        } else if (includeWork && matchesQuery(item.title, needle)) {
          workResults.push({
            kind: "assignment",
            id: item.id,
            academyId,
            academyName,
            title: item.title,
            dueAt: item.dueAt,
            submitted: item.receipt !== null,
            blockedReason: item.blockedReason,
            lessonTitle: item.lesson?.title ?? null,
          });
        }
      }
    }

    if (exams) {
      for (const item of exams) {
        if (isInitial) {
          authExams.add(`${academyId}:${item.examId}`);
        } else if (includeWork && matchesQuery(item.title, needle)) {
          workResults.push({
            kind: "exam",
            id: item.examId,
            academyId,
            academyName,
            title: item.title,
            opensAt: item.opensAt,
            closesAt: item.closesAt,
            phase: item.phase,
            action: item.action,
          });
        }
      }
    }
  }

  if (isInitial) {
    recentCandidates.sort((a, b) => a.priority - b.priority || a.order - b.order);
    return {
      lessons: [],
      work: [],
      recentUnits: recentCandidates.slice(0, MAX_RECENT_UNITS).map((c) => c.unit),
      authorized: {
        units: [...authUnits],
        lessons: [...authLessons],
        assignments: [...authAssignments],
        exams: [...authExams],
        announcements: [],
        academicNotes: [],
      },
    };
  }

  // Order lessons section: matching units first, then matching nested sections, then matching individual lessons.
  unitResults.sort((a, b) => matchRank(a.title, needle) - matchRank(b.title, needle));
  sectionResults.sort((a, b) => matchRank(a.title, needle) - matchRank(b.title, needle));
  lessonResults.sort((a, b) => matchRank(a.title, needle) - matchRank(b.title, needle));
  workResults.sort((a, b) => matchRank(a.title, needle) - matchRank(b.title, needle));

  return {
    lessons: [...unitResults, ...sectionResults, ...lessonResults].slice(0, MAX_LESSONS_RESULTS),
    work: workResults.slice(0, MAX_WORK_RESULTS),
    recentUnits: [],
    authorized: null,
  };
}
