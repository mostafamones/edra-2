export const METADATA_STALE_MS = 5 * 60_000;

// Every key is prefixed by ["groups", academyId] so one invalidation covers an academy's group data.
export const groupsRootKey = (academyId: string) => ["groups", academyId] as const;
export const academicYearQueryKey = (academyId: string) => [...groupsRootKey(academyId), "year"] as const;
export const structureQueryKey = (academyId: string) => [...groupsRootKey(academyId), "structure"] as const;
export const groupListQueryKey = (academyId: string, archived: boolean) =>
  [...groupsRootKey(academyId), "list", archived ? "archived" : "active"] as const;
export const groupQueryKey = (academyId: string, groupId: string) => [...groupsRootKey(academyId), "detail", groupId] as const;
/** What references each group. Schedule and student-record mutations invalidate this key. */
export const groupDependencyQueryKey = (academyId: string) => [...groupsRootKey(academyId), "dependencies"] as const;
