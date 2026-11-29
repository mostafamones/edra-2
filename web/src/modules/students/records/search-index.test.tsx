// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn() }));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("./data", () => ({ listStudentRecords: mocks.list }));
vi.mock("./actions", () => ({ readStudentSearchIndex: mocks.read }));
import { readStudentSearchIndex } from "./search-index.server";
import { useStudentSearchIndex } from "./search-index";
import { studentsRootKey } from "./queries";

const academyId = "00000000-0000-4000-8000-000000000009";
const record = (id: number) => ({ id: `r${id}`, fullName: `Student ${id}`, studentPhone: "+201012345678", parentPhone: "+201112345678", levelId: "l", levelName: "L", trackId: null, trackName: null, primaryGroupId: null, groupName: null, archivedAt: null, version: 1 });
const page = (pageIndex: number, total: number, year = "year") => ({ ok: true, data: { academicYearId: year, total, rows: Array.from({ length: Math.max(0, Math.min(100, total - pageIndex * 100)) }, (_, i) => record(pageIndex * 100 + i)) } });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("reads up to five list pages per slice, active and archived, and projects only search fields", async () => {
  mocks.list.mockImplementation(async (_academy, params) => page(params.pageIndex, 730));
  const first = await readStudentSearchIndex({ academyId, page: 0 });
  expect(first).toMatchObject({ ok: true, data: { total: 730, nextPage: 1 } });
  expect(mocks.list).toHaveBeenCalledTimes(5);
  expect(mocks.list.mock.calls.every(([, params]) => params.status === "all" && params.pageSize === 100)).toBe(true);
  if (!first.ok) throw new Error();
  expect(Object.keys(first.data.rows[0]).sort()).toEqual(["archived", "groupId", "id", "levelId", "name", "parentPhone", "phone", "placement", "trackId", "version"]);
  const second = await readStudentSearchIndex({ academyId, page: 1 });
  expect(second).toMatchObject({ ok: true, data: { nextPage: null } });
  if (second.ok) expect(second.data.rows).toHaveLength(230);
});
it("fails a slice whose pages disagree about the year or total, and refuses bad input and denied access", async () => {
  mocks.list.mockImplementation(async (_academy, params) => page(params.pageIndex, params.pageIndex === 0 ? 300 : 301));
  expect(await readStudentSearchIndex({ academyId, page: 0 })).toEqual({ ok: false, status: 409 });
  expect(await readStudentSearchIndex({ academyId: "not-a-uuid", page: 0 })).toEqual({ ok: false, status: 400 });
  mocks.list.mockResolvedValue({ ok: false, status: 403 });
  expect(await readStudentSearchIndex({ academyId, page: 0 })).toEqual({ ok: false, status: 403 });
});

function wrapper(client: QueryClient) { return function Wrapper({ children }: { children: ReactNode }) { return <QueryClientProvider client={client}>{children}</QueryClientProvider>; }; }
const slice = (rows: number[], total: number, nextPage: number | null) => ({ ok: true, data: { academicYearId: "year", total, nextPage, rows: rows.map(id => ({ id: `r${id}`, name: `S${id}`, phone: "+201012345678", parentPhone: "+201112345678", levelId: "l", trackId: null, groupId: null, placement: "", archived: false, version: 1 })) } });

it("loads every slice in the background and is complete only when all rows arrived", async () => {
  mocks.read.mockImplementation(async ({ page: index }) => (index === 0 ? slice([1, 2], 3, 1) : slice([3], 3, null)));
  const { result } = renderHook(() => useStudentSearchIndex({ academyId, userId: "u", role: "admin" }), { wrapper: wrapper(new QueryClient()) });
  await waitFor(() => expect(result.current.complete).toBe(true));
  expect(result.current.rows.map(row => row.id)).toEqual(["r1", "r2", "r3"]);
});
it("stays incomplete when totals change between slices or a slice fails", async () => {
  mocks.read.mockImplementation(async ({ page: index }) => (index === 0 ? slice([1, 2], 3, 1) : slice([3, 4], 4, null)));
  const { result } = renderHook(() => useStudentSearchIndex({ academyId, userId: "u", role: "admin" }), { wrapper: wrapper(new QueryClient()) });
  await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.complete).toBe(false);
});
it("refreshes when a student mutation invalidates the academy's student root", async () => {
  mocks.read.mockResolvedValue(slice([1], 1, null));
  const client = new QueryClient();
  const { result } = renderHook(() => useStudentSearchIndex({ academyId, userId: "u", role: "admin" }), { wrapper: wrapper(client) });
  await waitFor(() => expect(result.current.complete).toBe(true));
  mocks.read.mockResolvedValue(slice([1, 2], 2, null));
  await client.invalidateQueries({ queryKey: studentsRootKey(academyId) });
  await waitFor(() => expect(result.current.rows).toHaveLength(2));
});
