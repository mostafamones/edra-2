import "@tanstack/react-start/server-only";
import type { Authority } from "@/lib/supabase/authority";

type StaffAcademy = { id: string; name: string; slug: string; role: string };

export type McpReadScope = { audience: "staff"; academyIds: string[]; mode: "single_academy" | "explicit_academies" | "all_active_staff_academies" };
export type McpProvenance = { source: string; academyId?: string; recordCount?: number };
export type McpReadEnvelope<T> = {
  data: T;
  scope: McpReadScope;
  asOf: string;
  provenance: McpProvenance[];
};

const scopeFor = (academyIds: string[], mode: McpReadScope["mode"]): McpReadScope => ({
  audience: "staff", academyIds: [...academyIds], mode,
});

/** The current staff projection. Academy membership is resolved before this adapter is called. */
export function getMcpStaffContext(academies: StaffAcademy[], canEdit: boolean): McpReadEnvelope<{
  academies: Array<StaffAcademy & { permissions: { read: true; lessonDraftWrite: boolean } }>;
  capabilities: { lessonDraftWrite: boolean; studentData: "read"; crossAcademyAnalysis: true };
}> {
  const asOf = new Date().toISOString();
  return {
    data: {
      academies: academies.map(academy => ({ ...academy, permissions: { read: true, lessonDraftWrite: canEdit } })),
      capabilities: { lessonDraftWrite: canEdit, studentData: "read", crossAcademyAnalysis: true },
    },
    scope: scopeFor(academies.map(academy => academy.id), "all_active_staff_academies"),
    asOf,
    provenance: [{ source: "academy_memberships", recordCount: academies.length }],
  };
}

/**
 * Bounded academy home projection. Counts are head-only queries and contain no student PII. Students and groups
 * count the open academic year only (zero when no year is open). Online-only students never belong to groups, so
 * group enrollment adds up to `inPerson - inPersonWithoutGroup`, not to the student total.
 */
export async function getMcpAcademyOverview(authority: Authority, academy: StaffAcademy): Promise<McpReadEnvelope<{
  academy: Pick<StaffAcademy, "id" | "name" | "slug" | "role">;
  currentYear: { id: string; startYear: number; startsOn: string | null; endsOn: string | null } | null;
  counts: {
    students: { total: number; inPerson: number; onlineOnly: number; inPersonWithoutGroup: number };
    activeGroups: number; nonArchivedLessons: number;
  };
}>> {
  const { db } = authority;
  const [yearResult, lessonsResult] = await Promise.all([
    db.from("academic_years").select("id,start_year,starts_on,ends_on").eq("academy_id", academy.id)
      .is("closed_at", null).order("start_year", { ascending: false }).limit(1).maybeSingle(),
    db.from("content_lessons").select("id", { count: "exact", head: true }).eq("academy_id", academy.id).neq("state", "archived"),
  ]);
  if (yearResult.error || lessonsResult.error) throw new Error("Unable to read academy overview.");
  const year = yearResult.data;
  const active = () => db.from("annual_student_records").select("id", { count: "exact", head: true })
    .eq("academy_id", academy.id).eq("academic_year_id", year!.id).is("archived_at", null);
  const zero = { count: 0, error: null };
  const [total, online, ungrouped, groups] = year ? await Promise.all([
    active(),
    active().eq("participation_type", "online_only"),
    active().eq("participation_type", "in_person").is("primary_group_id", null),
    db.from("groups").select("id", { count: "exact", head: true }).eq("academy_id", academy.id).eq("academic_year_id", year.id).is("archived_at", null),
  ]) : [zero, zero, zero, zero];
  if (total.error || online.error || ungrouped.error || groups.error) throw new Error("Unable to read academy overview.");
  const students = {
    total: total.count ?? 0, inPerson: (total.count ?? 0) - (online.count ?? 0), onlineOnly: online.count ?? 0, inPersonWithoutGroup: ungrouped.count ?? 0,
  };
  const asOf = new Date().toISOString();
  return {
    data: {
      academy: { id: academy.id, name: academy.name, slug: academy.slug, role: academy.role },
      currentYear: year ? { id: year.id, startYear: year.start_year, startsOn: year.starts_on, endsOn: year.ends_on } : null,
      counts: { students, activeGroups: groups.count ?? 0, nonArchivedLessons: lessonsResult.count ?? 0 },
    },
    scope: scopeFor([academy.id], "single_academy"),
    asOf,
    provenance: [
      { source: "academies", academyId: academy.id, recordCount: 1 },
      { source: "academic_years", academyId: academy.id, recordCount: year ? 1 : 0 },
      { source: "annual_student_records", academyId: academy.id, recordCount: students.total },
      { source: "groups", academyId: academy.id, recordCount: groups.count ?? 0 },
      { source: "content_lessons", academyId: academy.id, recordCount: lessonsResult.count ?? 0 },
    ],
  };
}
