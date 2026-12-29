// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getQueryClient } from "@/lib/query-client";

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const YEAR = { id: "22222222-2222-4222-8222-222222222222", academy_id: ACADEMY, start_year: 2026, starts_on: "2026-09-01", ends_on: "2027-06-30" };

const state = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        maybeSingle: async () => {
          state.calls += 1;
          await Promise.resolve();
          return { data: YEAR, error: null };
        },
      };
      return chain;
    },
  }),
}));

import { academicYearQueryKey, loadActiveYear } from "./queries";

beforeEach(() => {
  state.calls = 0;
  getQueryClient().clear();
});

describe("loadActiveYear", () => {
  it("coalesces concurrent callers without deadlocking when invoked from academicYearQueryKey", async () => {
    const queryClient = getQueryClient();
    const [fromQuery, fromHelper] = await Promise.all([
      queryClient.fetchQuery({ queryKey: academicYearQueryKey(ACADEMY), queryFn: () => loadActiveYear(ACADEMY) }),
      loadActiveYear(ACADEMY),
    ]);
    expect(fromQuery).toEqual(YEAR);
    expect(fromHelper).toEqual(YEAR);
    expect(state.calls).toBe(1);

    // Subsequent reads reuse the fresh cache entry without another query.
    expect(await loadActiveYear(ACADEMY)).toEqual(YEAR);
    expect(state.calls).toBe(1);
  });
});
