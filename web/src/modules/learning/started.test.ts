import { describe, expect, it } from "vitest";

import { lessonFinished, lessonStarted, lessonStatus } from "./started";

describe("lessonStarted", () => {
  it("needs a completed or partly watched item", () => {
    expect(lessonStarted({})).toBe(false);
    expect(lessonStarted({ progress: { items: [{ completed: false, watchedSeconds: 0 }] } })).toBe(false);
    expect(lessonStarted({ progress: { items: [{ completed: false, watchedSeconds: 12 }] } })).toBe(true);
    expect(lessonStarted({ progress: { items: [{ completed: true }] } })).toBe(true);
  });
});

describe("lessonStatus", () => {
  it("distinguishes completed, expired, and both together", () => {
    const complete = { items: [], completed: 2, total: 2 };
    const incomplete = { items: [], completed: 1, total: 2 };
    expect(lessonStatus({ access: { status: "active" }, progress: incomplete })).toBe("active");
    expect(lessonStatus({ access: { status: "active" }, progress: complete })).toBe("completed");
    expect(lessonStatus({ access: { status: "expired" }, progress: incomplete })).toBe("expired");
    expect(lessonStatus({ access: { status: "expired" }, progress: complete })).toBe("finished");
    expect(lessonStatus({ access: { status: "active", expiresAt: "2026-01-01T00:00:00Z" }, progress: complete }, Date.parse("2026-01-02T00:00:00Z"))).toBe("finished");
  });
});

describe("lessonFinished", () => {
  it("is fully completed or expired", () => {
    const active = { status: "active" };
    expect(lessonFinished({ access: active })).toBe(false);
    expect(lessonFinished({ access: active, progress: { items: [], completed: 0, total: 0 } })).toBe(false);
    expect(lessonFinished({ access: active, progress: { items: [], completed: 2, total: 3 } })).toBe(false);
    expect(lessonFinished({ access: active, progress: { items: [], completed: 3, total: 3 } })).toBe(true);
    expect(lessonFinished({ access: { status: "expired" } })).toBe(true);
    expect(lessonFinished({ access: { status: "active", expiresAt: "2026-01-01T00:00:00Z" } }, Date.parse("2026-01-02T00:00:00Z"))).toBe(true);
    expect(lessonFinished({ access: { status: "active", expiresAt: "2026-01-03T00:00:00Z" } }, Date.parse("2026-01-02T00:00:00Z"))).toBe(false);
  });
});
