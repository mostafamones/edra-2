import { describe, expect, it } from "vitest";

import { announcementInputSchema, audienceInputSchema, emojiSchema, nextCursor, targetSchema } from "./validation";

const G = "11111111-1111-4111-8111-111111111111";

describe("announcement input", () => {
  it("keeps staff announcements separate from student audiences", () => {
    const base = { title: "Staff meeting", body: "At 5", records: [], publishOn: null };
    expect(announcementInputSchema.safeParse({ ...base, mode: "staff", delivery: null, targets: [{ kind: "staff" }] }).success).toBe(true);
    expect(announcementInputSchema.safeParse({ ...base, mode: "staff", delivery: null, targets: [{ kind: "staff" }, { kind: "group", id: G }] }).success).toBe(false);
    expect(announcementInputSchema.safeParse({ ...base, mode: "students", delivery: "both", targets: [{ kind: "staff" }] }).success).toBe(false);
    expect(announcementInputSchema.safeParse({ ...base, mode: "students", delivery: null, targets: [{ kind: "group", id: G }] }).success).toBe(false);
    expect(audienceInputSchema.safeParse({ mode: "students", delivery: "parents", targets: [{ kind: "academy" }, { kind: "group", id: G }] }).success).toBe(true);
  });

  it("requires a title, a non-blank body and at least one target", () => {
    const valid = { title: "Room change", body: "Room 4", mode: "students", delivery: "students", targets: [{ kind: "group", id: G }], records: [], publishOn: null };
    expect(announcementInputSchema.safeParse(valid).success).toBe(true);
    expect(announcementInputSchema.safeParse({ ...valid, title: "  " }).success).toBe(false);
    expect(announcementInputSchema.safeParse({ ...valid, body: "\n\n" }).success).toBe(false);
    expect(announcementInputSchema.safeParse({ ...valid, targets: [] }).success).toBe(false);
  });

  it("identifies grades by level id and other records by UUID", () => {
    expect(targetSchema.safeParse({ kind: "level", id: "secondary-1" }).success).toBe(true);
    expect(targetSchema.safeParse({ kind: "group", id: "secondary-1" }).success).toBe(false);
    expect(targetSchema.safeParse({ kind: "academy", id: G }).success).toBe(false);
    expect(targetSchema.safeParse({ kind: "student", id: G }).success).toBe(true);
  });

  it("accepts one emoji, never arbitrary text", () => {
    for (const value of ["👍", "❤️", "🇪🇬", "1️⃣", "👨‍👩‍👧"]) expect(emojiSchema.safeParse(value).success).toBe(true);
    for (const value of ["ok", "👍 👍", "", "<b>"]) expect(emojiSchema.safeParse(value).success).toBe(false);
  });

  it("pages by the last item only when a page is full", () => {
    const items = [{ id: "a", publishedAt: "2026-12-15T10:00:00Z" }, { id: "b", publishedAt: "2026-12-14T10:00:00Z" }];
    expect(nextCursor(items, 2)).toEqual({ before: "2026-12-14T10:00:00Z", beforeId: "b" });
    expect(nextCursor(items, 3)).toBeNull();
  });
});
