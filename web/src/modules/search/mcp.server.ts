import "@tanstack/react-start/server-only";
import { literalSearch } from "@/lib/search";
import type { Authority } from "@/lib/supabase/authority";
import type { McpReadEnvelope, McpProvenance } from "../academies/mcp.server";

type SearchKind = "students" | "lessons";
type SearchAcademy = { id: string; name: string; slug: string; role: string };

export async function searchMcp(
  authority: Authority,
  academies: SearchAcademy[],
  academyIds: string[],
  queryText: string,
  kinds: SearchKind[],
  limit: number,
): Promise<McpReadEnvelope<{ query: string; groups: Array<{
  academy: Pick<SearchAcademy, "id" | "name" | "slug">;
  students: Array<{ id: string; name: string; levelId: string; trackId: string | null; groupId: string | null; participationType: string }>;
  lessons: Array<{ id: string; title: string; state: string; version: number; updatedAt: string }>;
}>; nextCursor: null }>> {
  const selected = academyIds.map(id => academies.find(academy => academy.id === id)).filter((academy): academy is SearchAcademy => Boolean(academy));
  if (selected.length !== academyIds.length) throw new Error("Academy unavailable.");
  const pattern = literalSearch(queryText);
  const asOf = new Date().toISOString();
  const grouped = await Promise.all(selected.map(async academy => {
    const [studentsResult, lessonsResult] = await Promise.all([
      kinds.includes("students")
        ? authority.db.from("annual_student_records").select("id,full_name,level_id,track_id,primary_group_id,participation_type")
          .eq("academy_id", academy.id).is("archived_at", null).ilike("full_name", pattern).order("id").limit(limit)
        : Promise.resolve({ data: [], error: null }),
      kinds.includes("lessons")
        ? authority.db.from("content_lessons").select("id,state,version,updated_at,title:draft->>title")
          .eq("academy_id", academy.id).neq("state", "archived").ilike("draft->>title", pattern).order("id").limit(limit)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (studentsResult.error || lessonsResult.error) throw new Error("Unable to search Edra.");
    const students = (studentsResult.data ?? []).map(row => ({
      id: row.id, name: row.full_name, levelId: row.level_id, trackId: row.track_id,
      groupId: row.primary_group_id, participationType: row.participation_type,
    }));
    const lessons = (lessonsResult.data ?? []).map(row => ({
      id: row.id, title: typeof row.title === "string" ? row.title : "Untitled lesson", state: row.state,
      version: row.version, updatedAt: row.updated_at,
    }));
    return {
      group: { academy: { id: academy.id, name: academy.name, slug: academy.slug }, students, lessons },
      provenance: [
        { source: "annual_student_records", academyId: academy.id, recordCount: students.length },
        { source: "content_lessons", academyId: academy.id, recordCount: lessons.length },
      ] satisfies McpProvenance[],
    };
  }));
  const groups = grouped.map(item => item.group);
  return {
    data: { query: queryText, groups, nextCursor: null },
    scope: { audience: "staff", academyIds: [...academyIds], mode: academyIds.length === 1 ? "single_academy" : "explicit_academies" },
    asOf,
    provenance: grouped.flatMap(item => item.provenance),
  };
}
