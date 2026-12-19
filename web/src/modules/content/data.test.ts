import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ authority: vi.fn(), from: vi.fn(), membership: vi.fn(), range: vi.fn() }));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({ cookieAuthority: api.authority }));
vi.mock("@/modules/academies/structure", () => ({ readOfferingTrackLabels: vi.fn() }));
import { readReuseSources } from "./data";

const academyId = "11111111-1111-4111-8111-111111111111", lessonId = "22222222-2222-4222-8222-222222222222";
const query = { select: vi.fn(), eq: vi.fn(), neq: vi.fn(), order: vi.fn(), limit: vi.fn(), range: api.range };
const document = { title: "Published title", description: "", accessDays: 7, items: [] };

beforeEach(() => {
  vi.clearAllMocks();
  for (const method of [query.select, query.eq, query.neq, query.order, query.limit]) method.mockReturnValue(query);
  api.authority.mockResolvedValue({ userId: "staff", db: { from: api.from } });
  const membership = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), maybeSingle: api.membership };
  for (const method of [membership.select, membership.eq, membership.is]) method.mockReturnValue(membership);
  api.from.mockImplementation(table => table === "academy_memberships" ? membership : query);
  api.membership.mockResolvedValue({ data: { role: "instructor" }, error: null });
  api.range.mockResolvedValue({ data: [], error: null });
});

it("rejects callers without an active academy membership before reading sources", async () => {
  api.membership.mockResolvedValue({ data: null, error: null });
  await expect(readReuseSources(academyId, lessonId)).rejects.toThrow("no longer have access");
  expect(api.from).not.toHaveBeenCalledWith("content_lessons");
});

it("uses published snapshots, scopes the academy and excludes the target lesson", async () => {
  api.range.mockResolvedValue({ data: [{ id: "source", title: "Current title", revisions: [{ document }] }, { id: "missing", title: "No publication", revisions: [] }], error: null });
  expect(await readReuseSources(academyId, lessonId)).toEqual([{ id: "source", title: "Current title", items: [] }]);
  expect(query.eq).toHaveBeenCalledWith("academy_id", academyId);
  expect(query.eq).toHaveBeenCalledWith("state", "published");
  expect(query.neq).toHaveBeenCalledWith("id", lessonId);
  expect(query.order).toHaveBeenCalledWith("revision", { referencedTable: "revisions", ascending: false });
  expect(query.limit).toHaveBeenCalledWith(1, { referencedTable: "revisions" });
});

it("loads all source pages without fetching full details for every lesson", async () => {
  const row = { id: "source", title: "Lesson", revisions: [{ document }] };
  api.range.mockResolvedValueOnce({ data: Array.from({ length: 500 }, () => row), error: null })
    .mockResolvedValueOnce({ data: [row], error: null });
  expect(await readReuseSources(academyId, lessonId)).toHaveLength(501);
  expect(api.range.mock.calls).toEqual([[0, 499], [500, 999]]);
  expect(api.from.mock.calls).toEqual([["academy_memberships"], ["content_lessons"], ["content_lessons"]]);
});

it("scopes the bearer catalog read to one academic year's programs", async () => {
  const { readContentWorkspace } = await import("./data");
  const { readOfferingTrackLabels } = await import("@/modules/academies/structure");
  vi.mocked(readOfferingTrackLabels).mockResolvedValue([]);
  const filters: [string, string, unknown][] = [];
  const table = (name: string, rows: unknown[]) => {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "order", "is"]) chain[method] = () => chain;
    chain.eq = (column: string, value: unknown) => { filters.push([name, `eq:${column}`, value]); return chain; };
    chain.in = (column: string, value: unknown) => { filters.push([name, `in:${column}`, value]); return chain; };
    chain.range = async () => ({ data: rows, error: null });
    chain.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
    return chain;
  };
  const membership = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), maybeSingle: api.membership };
  for (const method of [membership.select, membership.eq, membership.is]) method.mockReturnValue(membership);
  api.from.mockImplementation((name: string) => name === "academy_memberships" ? membership
    : name === "academic_years" ? table(name, [{ id: "y-new", start_year: 2026, closed_at: null }, { id: "y-old", start_year: 2025, closed_at: "2026-06-01" }])
    : name === "content_programs" ? table(name, [{ id: "p-1", academic_year_id: "y-new" }])
    : table(name, []));
  const workspace = await readContentWorkspace(academyId, undefined, { year: null });
  expect(workspace.programs.map((p) => p.id)).toEqual(["p-1"]);
  expect(filters).toContainEqual(["content_programs", "eq:academic_year_id", "y-new"]);
  for (const scoped of ["content_lessons", "content_curriculum_sections", "content_curriculum_placements"]) {
    expect(filters).toContainEqual([scoped, "in:program_id", ["p-1"]]);
  }
  filters.length = 0;
  await readContentWorkspace(academyId, undefined, { year: "y-old" });
  expect(filters).toContainEqual(["content_programs", "eq:academic_year_id", "y-old"]);
});
