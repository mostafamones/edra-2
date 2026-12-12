import type { QueryClient } from "@tanstack/react-query";

const KINDS = new Set(["staff-student-progress", "staff-student-activity"]);

/** Keys: ["learning", academy, kind, record, placement, ...]. Under ["learning"], so access, playback and suspension invalidations reach them. */
export const studentProgressKey = (academyId: string, recordId: string, placement: string, page: number, search: string) =>
  ["learning", academyId, "staff-student-progress", recordId, placement, page, search] as const;
export const studentActivityKey = (academyId: string, recordId: string, placement: string) =>
  ["learning", academyId, "staff-student-activity", recordId, placement] as const;

/** Refreshes Progress and the viewing timeline for the affected records only (every record of the academy when none are named). */
export function invalidateStudentProgress(client: QueryClient, academyId: string, recordIds?: Iterable<string>) {
  const ids = recordIds ? new Set(recordIds) : null;
  return client.invalidateQueries({
    predicate: ({ queryKey: key }) => key[0] === "learning" && key[1] === academyId && KINDS.has(key[2] as string) && (!ids || ids.has(key[3] as string)),
  });
}
