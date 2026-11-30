import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import type { AcademyRole } from "@/modules/academies/roles";
import { studentsRootKey } from "./queries";
import { readStudentSearchIndex } from "./actions";

/** A student as the search menu needs it: identity, contacts and placement only. */
export type StudentIndexRow = {
  id: string; name: string; phone: string; parentPhone: string;
  levelId: string; trackId: string | null; groupId: string | null; placement: string;
  archived: boolean; version: number;
};
export type StudentIndexPage = { academicYearId: string | null; rows: StudentIndexRow[]; total: number; nextPage: number | null };

/** shortcut: 20 slices = 10,000 records; larger academies stay marked incomplete and rely on server search. */
export const STUDENT_INDEX_MAX_SLICES = 20;

export class StudentIndexError extends Error {
  constructor(readonly status: number) { super(`Student index failed with status ${status}`); }
}

/**
 * Under the academy's student root, so every student mutation (which invalidates that root) refreshes it.
 * The actor and role are in the key; sign-out clears the cache and membership loss removes the academy's queries.
 */
export const studentSearchIndexKey = (academyId: string, userId: string, role: AcademyRole) =>
  [...studentsRootKey(academyId), "search-index", userId, role] as const;

export function studentSearchIndexOptions(academyId: string, userId: string, role: AcademyRole) {
  return infiniteQueryOptions({
    queryKey: studentSearchIndexKey(academyId, userId, role),
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const result = await readStudentSearchIndex({ academyId, page: pageParam }, signal);
      if (!result.ok) throw new StudentIndexError(result.status);
      return result.data;
    },
    getNextPageParam: (last, pages) => (last.nextPage !== null && pages.length < STUDENT_INDEX_MAX_SLICES ? last.nextPage : undefined),
    // In memory only (never persisted): kept warm for the menu, refreshed by student mutations and after five minutes.
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

export type StudentIndex = {
  rows: StudentIndexRow[];
  academicYearId: string | null;
  /** True only when every record of the year was read and no slice failed. */
  complete: boolean;
  loading: boolean;
  failed: boolean;
};

/** Warms the index in the background, slice after slice, while `enabled`. */
export function useStudentSearchIndex(scope: { academyId: string; userId: string; role: AcademyRole } | null): StudentIndex {
  const query = useInfiniteQuery({
    ...studentSearchIndexOptions(scope?.academyId ?? "", scope?.userId ?? "", scope?.role ?? "instructor"),
    enabled: Boolean(scope),
  });
  const { hasNextPage, isFetching, isError, fetchNextPage } = query;
  useEffect(() => { if (hasNextPage && !isFetching && !isError) void fetchNextPage(); }, [hasNextPage, isFetching, isError, fetchNextPage]);
  return useMemo(() => {
    const pages = query.data?.pages ?? [];
    const seen = new Set<string>(), rows: StudentIndexRow[] = [];
    for (const page of pages) for (const row of page.rows) if (!seen.has(row.id)) { seen.add(row.id); rows.push(row); }
    const last = pages.at(-1);
    return {
      rows, academicYearId: pages[0]?.academicYearId ?? null,
      // Offset slices can skip or repeat rows when records change between them, so totals must agree throughout.
      complete: Boolean(last && last.nextPage === null && !query.isError && pages.every(page => page.total === last.total) && rows.length === last.total),
      loading: query.isFetching, failed: query.isError,
    };
  }, [query.data, query.isError, query.isFetching]);
}
