import { describe, expect, it } from "vitest";
import { isNew, shortWhen } from "./inbox";
import type { ConcernInboxEntry } from "../validation";

describe("shortWhen", () => {
  const now = new Date(2026, 10, 28, 15, 0);
  it("uses time today, then yesterday, weekday and date", () => {
    expect(shortWhen(new Date(2026, 10, 28, 9, 5).toISOString(), now)).toMatch(/9/);
    expect(shortWhen(new Date(2026, 10, 27, 23, 0).toISOString(), now)).toBe("Yesterday");
    expect(shortWhen(new Date(2026, 10, 24).toISOString(), now)).toBe(new Date(2026, 10, 24).toLocaleDateString([], { weekday: "short" }));
    expect(shortWhen(new Date(2025, 0, 3).toISOString(), now)).toMatch(/2025/);
  });
});

describe("isNew", () => {
  const now = Date.parse("2026-11-28T15:00:00Z");
  const entry = (over: Partial<ConcernInboxEntry>) => ({ pinned: false, lastReadSeq: 4, createdAt: "2026-11-27T10:00:00Z", ...over }) as ConcernInboxEntry;
  it("marks threads created within three hours or never opened, never the staff room", () => {
    expect(isNew(entry({ createdAt: "2026-11-28T12:30:00Z" }), now)).toBe(true);
    expect(isNew(entry({ createdAt: "2026-11-28T11:59:00Z" }), now)).toBe(false);
    expect(isNew(entry({ lastReadSeq: 0 }), now)).toBe(true);
    expect(isNew(entry({ pinned: true, lastReadSeq: 0, createdAt: "2026-11-28T14:00:00Z" }), now)).toBe(false);
  });
});
