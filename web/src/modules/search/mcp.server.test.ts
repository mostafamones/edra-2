import { describe, expect, it, vi } from "vitest";
import type { Authority } from "@/lib/supabase/authority";
import { searchMcp } from "./mcp.server";

const academy = { id: "11111111-1111-4111-8111-111111111111", name: "Algebra", slug: "algebra", role: "instructor" };
const other = { id: "22222222-2222-4222-8222-222222222222", name: "Geometry", slug: "geometry", role: "admin" };

function chain(result: unknown) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "is", "ilike", "order", "limit", "neq"]) builder[method] = () => builder;
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return builder;
}

describe("MCP search projections", () => {
  it("keeps multi-academy matches grouped and omits contact details", async () => {
    const from = vi.fn((table: string) => table === "annual_student_records"
      ? chain({ data: [{ id: "student", full_name: "A Student", level_id: "L1", track_id: null, primary_group_id: null, participation_type: "in_person", student_phone: "+1" }], error: null })
      : chain({ data: [{ id: "lesson", title: "Roots", state: "draft", version: 3, updated_at: "2026-12-29T00:00:00Z" }], error: null }));
    const result = await searchMcp({ db: { from } } as unknown as Authority, [academy, other], [academy.id, other.id], "root", ["students", "lessons"], 10);
    expect(result.data.groups).toHaveLength(2);
    expect(result.data.groups[0]).toMatchObject({ academy: { id: academy.id }, students: [{ id: "student", name: "A Student" }], lessons: [{ id: "lesson", title: "Roots" }] });
    expect(result.data.groups[0].students[0]).not.toHaveProperty("student_phone");
    expect(result.scope.mode).toBe("explicit_academies");
    expect(result.scope.academyIds).toEqual([academy.id, other.id]);
    expect(result.provenance).toHaveLength(4);
  });

  it("rejects an academy outside the current staff membership projection", async () => {
    await expect(searchMcp({ db: {} } as unknown as Authority, [academy], [other.id], "root", ["lessons"], 10)).rejects.toThrow("Academy unavailable.");
  });
});
