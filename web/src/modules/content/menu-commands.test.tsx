// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const api = vi.hoisted(() => ({ workspace: vi.fn(), options: vi.fn(), batches: vi.fn(), batch: vi.fn(), generate: vi.fn(), copy: vi.fn() }));
vi.mock("./actions", () => ({ loadWorkspace: api.workspace }));
vi.mock("./coupons/actions", () => ({ loadCouponOptions: api.options, loadCouponBatches: api.batches, loadCouponBatch: api.batch, generateCoupons: api.generate }));
vi.mock("./access/actions", () => ({ loadAccessWorkspace: vi.fn(), grantLessonAccess: vi.fn(), revokeLessonAccess: vi.fn() }));
vi.mock("@/lib/clipboard", () => ({ copyText: api.copy }));
import { useContentMenuCommands } from "./menu-commands";

const YEAR = "00000000-0000-4000-8000-000000000001", TYPE = "00000000-0000-4000-8000-000000000002";
const academy = { id: "00000000-0000-4000-8000-000000000003", name: "Academy", slug: "academy", role: "admin" } as Parameters<typeof useContentMenuCommands>[0];
const code = (id: string, value: string, status = "unused") => ({ id, code: value, prefix: "VIP", status, redeemed_at: null, student_name: null, lesson_title: null });

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  api.workspace.mockResolvedValue({ lessons: [], programs: [], years: [], levelNames: {}, manager: false });
  api.options.mockResolvedValue({ ok: true, value: { userId: "user", programs: [{ id: "p", yearId: YEAR, year: 2026, closed: false, levelId: "sec-1", level: "Secondary 1", trackId: null, track: null }],
    types: [{ id: TYPE, programId: null, yearId: YEAR, levelId: null, trackId: null, name: "VIP", prefix: "VIP", isDefault: false, allTracks: true }] } });
  api.batches.mockResolvedValue({ ok: true, value: { userId: "user", manager: true, hasMore: false, batches: [
    { id: "full", created_at: "", prefix: "VIP", quantity: 1, type_name: "VIP", level: null, track: null, created_by_name: null, closed: false, redeemed: 1, revoked: 0 },
    { id: "open", created_at: "", prefix: "VIP", quantity: 3, type_name: "VIP", level: null, track: null, created_by_name: null, closed: false, redeemed: 1, revoked: 0 },
  ] } });
  api.batch.mockResolvedValue({ ok: true, value: { userId: "user", manager: true, codes: [code("c1", "AAAAAAAA", "redeemed"), code("c2", "BBBBBBBB"), code("c3", "CCCCCCCC")] } });
  api.copy.mockImplementation(async (text: string | Promise<string>) => { await text; });
});

function commands() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useContentMenuCommands(academy, "user", true, []), { wrapper });
}

it("/coupon copies an unused code of the type, and a different one the next time", async () => {
  const { result } = commands();
  await waitFor(() => expect(result.current.some(command => command.id === "coupon-copy")).toBe(true));
  const copy = result.current.find(command => command.id === "coupon-copy")!;
  expect(await copy.run({ type: TYPE })).toMatchObject({ ok: true, message: expect.stringContaining("BBBB") });
  expect(api.batch).toHaveBeenCalledTimes(1);
  expect(api.batch).toHaveBeenCalledWith({ academyId: academy!.id, batchId: "open" });
  expect(await copy.run({ type: TYPE })).toMatchObject({ ok: true, message: expect.stringContaining("CCCC") });
  expect(await copy.run({ type: TYPE })).toMatchObject({ ok: false, message: expect.stringContaining("No unused VIP coupons") });
});

it("/coupons generate creates the batch and copies every code", async () => {
  api.generate.mockResolvedValue({ ok: true, value: { batchId: "b", codes: [{ id: "x", code: "DDDDDDDD", prefix: "VIP" }, { id: "y", code: "EEEEEEEE", prefix: "VIP" }] } });
  const { result } = commands();
  await waitFor(() => expect(result.current.some(command => command.id === "coupon-generate")).toBe(true));
  const outcome = await result.current.find(command => command.id === "coupon-generate")!.run({ type: TYPE, count: "2" });
  expect(outcome).toMatchObject({ ok: true, message: "Generated and copied 2 VIP coupons." });
  expect(api.generate).toHaveBeenCalledWith(expect.objectContaining({ academyId: academy!.id, yearId: YEAR, typeId: TYPE, quantity: 2 }));
  expect(await api.copy.mock.calls[0][0]).toMatch(/DDDD.*\n.*EEEE/);
});
