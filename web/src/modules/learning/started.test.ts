import { describe, expect, it } from "vitest";

import { lessonStarted } from "./started";

describe("lessonStarted", () => {
  it("needs a completed or partly watched item", () => {
    expect(lessonStarted({})).toBe(false);
    expect(lessonStarted({ progress: { items: [{ completed: false, watchedSeconds: 0 }] } })).toBe(false);
    expect(lessonStarted({ progress: { items: [{ completed: false, watchedSeconds: 12 }] } })).toBe(true);
    expect(lessonStarted({ progress: { items: [{ completed: true }] } })).toBe(true);
  });
});
