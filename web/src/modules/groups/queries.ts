import { getQueryClient } from "@/lib/query-client";
import { createClient } from "@/lib/supabase/client";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { readOfferingTrackLabels } from "@/modules/academies/structure";

export const METADATA_STALE_MS = 5 * 60_000;

export type AcademicYear = { id: string; academy_id: string; start_year: number; starts_on: string; ends_on: string };
export type Level = { level_id: string; sort_order: number };
export type Track = { id: string; level_id: string; name: string; sort_order: number };
export type Group = {
  id: string;
  academy_id: string;
  academic_year_id: string;
  level_id: string;
  track_id: string | null;
  name: string;
  capacity: number | null;
  notes: string | null;
  archived_at: string | null;
};

const GROUP_COLUMNS = "id,academy_id,academic_year_id,level_id,track_id,name,capacity,notes,archived_at";

// Every key is prefixed by ["groups", academyId] so one invalidation covers an academy's group data.
export const groupsRootKey = (academyId: string) => ["groups", academyId] as const;
export const academicYearQueryKey = (academyId: string) => [...groupsRootKey(academyId), "year"] as const;
export const structureQueryKey = (academyId: string) => [...groupsRootKey(academyId), "structure"] as const;
export const groupListQueryKey = (academyId: string, archived: boolean) =>
  [...groupsRootKey(academyId), "list", archived ? "archived" : "active"] as const;
export const groupQueryKey = (academyId: string, groupId: string) => [...groupsRootKey(academyId), "detail", groupId] as const;
/** What references each group. Schedule and student-record mutations invalidate this key. */
export const groupDependencyQueryKey = (academyId: string) => [...groupsRootKey(academyId), "dependencies"] as const;

async function fetchActiveYear(academyId: string): Promise<AcademicYear | null> {
  const { data, error } = await createClient()
    .from("academic_years")
    .select("id,academy_id,start_year,starts_on,ends_on")
    .eq("academy_id", academyId)
    .is("closed_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // starts_on/ends_on are generated columns, typed nullable by the generator but never null.
  return data?.starts_on && data.ends_on ? { ...data, starts_on: data.starts_on, ends_on: data.ends_on } : null;
}

const inflightActiveYear = new Map<string, Promise<AcademicYear | null>>();

/** The academy's active academic year, or null when none is open. Deduplicated across concurrent callers. */
export async function loadActiveYear(academyId: string): Promise<AcademicYear | null> {
  if (typeof window === "undefined") return fetchActiveYear(academyId);
  const queryClient = getQueryClient();
  const key = academicYearQueryKey(academyId);
  const state = queryClient.getQueryState<AcademicYear | null>(key);
  // Reuse fresh cached data when no active fetch is already running for this key.
  if (state?.data !== undefined && state.fetchStatus !== "fetching" && !state.isInvalidated && Date.now() - state.dataUpdatedAt < METADATA_STALE_MS) {
    return state.data;
  }
  // Coalesce concurrent callers without re-entering QueryClient.fetchQuery on the same key (which deadlocks
  // when invoked as the queryFn of useQuery({ queryKey: academicYearQueryKey(academyId) })).
  const existing = inflightActiveYear.get(academyId);
  if (existing) return existing;
  const promise = fetchActiveYear(academyId).then((year) => {
    if (queryClient.getQueryState(key)?.fetchStatus !== "fetching") {
      queryClient.setQueryData(key, year);
    }
    return year;
  }).finally(() => {
    if (inflightActiveYear.get(academyId) === promise) inflightActiveYear.delete(academyId);
  });
  inflightActiveYear.set(academyId, promise);
  return promise;
}

/** Levels, tracks, and display names for an academy; independent of the academic year. */
export async function loadStructure(academyId: string) {
  const db = createClient();
  const [levels, tracks, names, trackYearLabels] = await Promise.all([
    db.from("academy_levels").select("level_id,sort_order,stopped_at").eq("academy_id", academyId).order("sort_order"),
    db.from("academy_tracks").select("id,level_id,name,sort_order,retired_at").eq("academy_id", academyId).order("sort_order"),
    db.from("global_levels").select("id,name"),
    readOfferingTrackLabels(academyId, db),
  ]);
  for (const result of [levels, tracks, names]) if (result.error) throw new Error(result.error.message);
  const allLevels = levels.data ?? [];
  const allTracks = tracks.data ?? [];
  const activeLevels: Level[] = [];
  const historicalLevels: Level[] = [];
  const availableLevels = new Set<string>();
  for (const row of allLevels) {
    const entry: Level = { level_id: row.level_id, sort_order: row.sort_order };
    historicalLevels.push(entry);
    if (row.stopped_at === null) {
      activeLevels.push(entry);
      availableLevels.add(row.level_id);
    }
  }
  const activeTracks: Track[] = [];
  const historicalTracks: Track[] = [];
  for (const row of allTracks) {
    const entry: Track = { id: row.id, level_id: row.level_id, name: row.name, sort_order: row.sort_order };
    historicalTracks.push(entry);
    if (row.retired_at === null && availableLevels.has(row.level_id)) activeTracks.push(entry);
  }
  return {
    levels: activeLevels,
    tracks: activeTracks,
    historicalLevels,
    historicalTracks,
    trackYearLabels,
    levelNames: Object.fromEntries((names.data ?? []).map((row) => [row.id, row.name])) as Record<string, string>,
  };
}

/** Groups for the active academic year, filtered in the database and read through every page. */
export async function loadGroups(academyId: string, options: { archived?: boolean } = {}) {
  const year = await loadActiveYear(academyId);
  if (!year) return { year: null, groups: [] as Group[] };
  const db = createClient();
  const groups = await fetchAllPages<Group>((from, to) => {
    const query = db.from("groups").select(GROUP_COLUMNS)
      .eq("academy_id", academyId).eq("academic_year_id", year.id);
    return (options.archived ? query.not("archived_at", "is", null) : query.is("archived_at", null))
      .order("name").order("id").range(from, to);
  });
  return { year, groups };
}

/** One group fetched directly by its tenant and id, so edits work regardless of list size. */
export async function loadGroup(academyId: string, groupId: string): Promise<Group | null> {
  const { data, error } = await createClient().from("groups").select(GROUP_COLUMNS)
    .eq("academy_id", academyId).eq("id", groupId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export type GroupDependencies = {
  /** Groups referenced by a schedule. */
  scheduledGroupIds: Set<string>;
  /** Groups referenced by any annual student record, active or archived. */
  studentGroupIds: Set<string>;
  /** Active student records placed in each group. */
  activeStudentCounts: Map<string, number>;
};

/**
 * What references each group. A group with schedules or student records cannot be archived or
 * change level/track; the database enforces the same rule.
 */
export async function loadGroupDependencies(academyId: string): Promise<GroupDependencies> {
  const db = createClient();
  const aggregated = await db.rpc("get_group_dependencies", { p_academy_id: academyId });
  if (!aggregated.error && aggregated.data && typeof aggregated.data === "object") {
    const payload = aggregated.data as {
      scheduled_group_ids?: string[];
      student_groups?: Array<{ group_id: string; active_count: number }>;
    };
    const activeStudentCounts = new Map<string, number>();
    const studentGroupIds = new Set<string>();
    for (const row of payload.student_groups ?? []) {
      studentGroupIds.add(row.group_id);
      if (row.active_count > 0) activeStudentCounts.set(row.group_id, row.active_count);
    }
    return {
      scheduledGroupIds: new Set(payload.scheduled_group_ids ?? []),
      studentGroupIds,
      activeStudentCounts,
    };
  }
  const [schedules, students] = await Promise.all([
    fetchAllPages<{ group_id: string | null; id: string }>((from, to) =>
      db.from("schedules").select("id,group_id").eq("academy_id", academyId)
        .not("group_id", "is", null).order("id").range(from, to)),
    fetchAllPages<{ id: string; primary_group_id: string | null; archived_at: string | null }>((from, to) =>
      db.from("annual_student_records").select("id,primary_group_id,archived_at").eq("academy_id", academyId)
        .not("primary_group_id", "is", null).order("id").range(from, to)),
  ]);
  const activeStudentCounts = new Map<string, number>();
  for (const record of students) {
    if (record.primary_group_id && !record.archived_at)
      activeStudentCounts.set(record.primary_group_id, (activeStudentCounts.get(record.primary_group_id) ?? 0) + 1);
  }
  return {
    scheduledGroupIds: new Set(schedules.flatMap((row) => (row.group_id ? [row.group_id] : []))),
    studentGroupIds: new Set(students.flatMap((row) => (row.primary_group_id ? [row.primary_group_id] : []))),
    activeStudentCounts,
  };
}
