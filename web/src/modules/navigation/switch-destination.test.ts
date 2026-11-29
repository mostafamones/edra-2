import { describe, expect, it } from "vitest";
import { academySwitchHref } from "./switch-destination";
import { internalStaffPath, internalStudentPath, publicHref } from "../../lib/routing";

describe("canonical navigation", () => {
  it("keeps manifest identities independent from public staff paths", () => {
    expect(internalStaffPath("/science/students", "science")).toBe("/app/students");
    expect(publicHref("/app/students/new", "science")).toBe("http://app.edra.localhost:3000/science/students/new");
    expect(internalStudentPath("/profile")).toBe("/learn/profile");
    expect(publicHref("/learn/profile")).toBe("http://learn.edra.localhost:3000/profile");
  });
  it("renders personal account inside the academy layout", () => {
    expect(publicHref("/app/manage/account", "science")).toBe("http://app.edra.localhost:3000/science/manage/account");
    expect(academySwitchHref("/science/manage/account", "science", { slug: "math", role: "admin" })).toBe("http://app.edra.localhost:3000/math/manage/account");
  });
  it("switches the academy while discarding record IDs and query filters", () => {
    expect(academySwitchHref("/science/schedules/private-id/edit?group=source", "science", { slug: "math", role: "admin" })).toBe("http://app.edra.localhost:3000/math/schedules");
    expect(academySwitchHref("/science/students/import?session=source", "science", { slug: "math", role: "admin" })).toBe("http://app.edra.localhost:3000/math/students");
  });
  it("returns assessment pages to the target academy's Assessments list without type, filters or record", () => {
    for (const path of ["/science/assessments?type=quiz&year=source&page=3", "/science/quizzes/source-id", "/science/exams/source-id/edit", "/science/assignments/new"]) {
      expect(academySwitchHref(path, "science", { slug: "math", role: "instructor" })).toBe("http://app.edra.localhost:3000/math/assessments");
    }
  });
  it("falls back to home for unavailable and unauthorized sections", () => {
    expect(academySwitchHref("/science/manage/notifications", "science", { slug: "math", role: "instructor" })).toBe("http://app.edra.localhost:3000/math");
    expect(academySwitchHref("/science/unknown/record", "science", { slug: "math", role: "owner" })).toBe("http://app.edra.localhost:3000/math");
  });
  it("preserves the instructor's coupon destination while switching academy scope", () => {
    expect(academySwitchHref("/science/manage/access", "science", { slug: "math", role: "instructor" })).toBe("http://app.edra.localhost:3000/math/manage/access");
  });
});
