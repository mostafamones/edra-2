import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ publicEnv: { supabaseUrl: "https://example.supabase.co" } }));

const { previewStudentEntry } = await import("./preview.server");
type Db = NonNullable<Parameters<typeof previewStudentEntry>[1]>;

const TOKEN = "A".repeat(43);

function fakeDb(rows: Record<string, unknown>) {
  const reads: unknown[][] = [];
  const db = {
    from: (table: string) => {
      const chain = {
        select: (columns: string) => { reads.push([table, "select", columns]); return chain; },
        eq: (...args: unknown[]) => { reads.push([table, "eq", ...args]); return chain; },
        is: (...args: unknown[]) => { reads.push([table, "is", ...args]); return chain; },
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
      };
      return chain;
    },
  };
  return { db: db as unknown as Db, reads };
}

describe("previewStudentEntry", () => {
  it("reads only display columns for the token's academy and its open year", async () => {
    const { db, reads } = fakeDb({
      student_enrollment_settings: { academy_id: "a1" },
      academies: { name: "Nile", icon: "atom", banner_artwork: "waves", banner_color: "#2f6fe0" },
      academic_years: { start_year: 2026 },
    });
    expect(await previewStudentEntry({ kind: "invite", token: TOKEN }, db)).toEqual({
      result: "valid", kind: "invite", academy: { name: "Nile", icon: "atom", bannerArtwork: "waves", bannerColor: "#2f6fe0" }, year: { startYear: 2026 },
    });
    expect(reads).toContainEqual(["student_enrollment_settings", "eq", "invite_token", TOKEN]);
    expect(reads).toContainEqual(["academies", "select", "name, icon, banner_artwork, banner_color"]);
    expect(reads).toContainEqual(["academic_years", "is", "closed_at", null]);
  });

  it("uses booking links for booking tokens and reports a missing year as null", async () => {
    const { db, reads } = fakeDb({ student_booking_links: { academy_id: "a1" }, academies: { name: "Nile", icon: "atom", banner_artwork: "waves", banner_color: null } });
    expect(await previewStudentEntry({ kind: "booking", token: TOKEN }, db)).toMatchObject({ result: "valid", kind: "booking", year: null });
    expect(reads[0]).toEqual(["student_booking_links", "select", "academy_id"]);
  });

  it("treats a revoked or unknown token as invalid and a missing service as unavailable", async () => {
    expect(await previewStudentEntry({ kind: "invite", token: TOKEN }, fakeDb({}).db)).toEqual({ result: "invalid" });
    expect(await previewStudentEntry({ kind: "invite", token: TOKEN }, null)).toEqual({ result: "unavailable" });
  });
});
