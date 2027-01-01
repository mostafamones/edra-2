import { describe, expect, it, vi } from "vitest";
import type { Authority } from "@/lib/supabase/authority";
import { getMcpAcademyOverview, getMcpStaffContext } from "./mcp.server";

const academy = { id: "11111111-1111-4111-8111-111111111111", name: "Algebra", slug: "algebra", role: "instructor" };

function chain(result: unknown) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "is", "order", "limit", "neq"]) builder[method] = () => builder;
  builder.maybeSingle = () => Promise.resolve(result);
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return builder;
}

describe("MCP academy projections", () => {
  it("returns staff scope and capabilities without exposing an actor identity", () => {
    const result = getMcpStaffContext([academy], true);
    expect(result.data).toEqual({ academies: [{ ...academy, permissions: { read: true, lessonDraftWrite: true } }], capabilities: {
      lessonDraftWrite: true, studentData: "read", crossAcademyAnalysis: true,
    } });
    expect(result.scope).toEqual({ audience: "staff", academyIds: [academy.id], mode: "all_active_staff_academies" });
    expect(result.provenance).toEqual([{ source: "academy_memberships", recordCount: 1 }]);
    expect(result.data).not.toHaveProperty("userId");
  });

  it("splits the open year's students by participation and counts in-person students without a group", async () => {
    const filters: string[][] = [];
    function students() {
      const applied: string[] = [];
      filters.push(applied);
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "is"]) builder[method] = (column: string, value: unknown) => { applied.push(`${method}:${column}=${String(value)}`); return builder; };
      // 300 active: 60 online only, 5 in person without a group.
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({
        count: applied.includes("eq:participation_type=online_only") ? 60 : applied.includes("is:primary_group_id=null") ? 5 : 300, error: null,
      }).then(resolve);
      return builder;
    }
    const from = vi.fn((table: string) => table === "academic_years"
      ? chain({ data: { id: "year", start_year: 2026, starts_on: "2026-01-01", ends_on: null }, error: null })
      : table === "annual_student_records" ? students()
        : table === "groups" ? chain({ count: 7, error: null }) : chain({ count: 13, error: null }));
    const result = await getMcpAcademyOverview({ db: { from } } as unknown as Authority, academy);
    expect(result.data).toEqual({
      academy, currentYear: { id: "year", startYear: 2026, startsOn: "2026-01-01", endsOn: null },
      counts: { students: { total: 300, inPerson: 240, onlineOnly: 60, inPersonWithoutGroup: 5 }, activeGroups: 7, nonArchivedLessons: 13 },
    });
    for (const applied of filters) expect(applied).toEqual(expect.arrayContaining(["eq:academic_year_id=year", "is:archived_at=null"]));
    expect(result.scope).toEqual({ audience: "staff", academyIds: [academy.id], mode: "single_academy" });
  });

  it("counts no students or groups when no academic year is open", async () => {
    const from = vi.fn((table: string) => table === "academic_years" ? chain({ data: null, error: null }) : chain({ count: 13, error: null }));
    const result = await getMcpAcademyOverview({ db: { from } } as unknown as Authority, academy);
    expect(result.data.counts).toEqual({ students: { total: 0, inPerson: 0, onlineOnly: 0, inPersonWithoutGroup: 0 }, activeGroups: 0, nonArchivedLessons: 13 });
    expect(from).toHaveBeenCalledTimes(2);
  });
});
