import { describe, expect, it } from "vitest";
import { studentBreadcrumbs } from "./student-breadcrumbs";

const academies = [{ slug: "coding-heaven", name: "Coding Heaven" }];

describe("student breadcrumbs", () => {
  it("resolves global pages without treating them as academies", () => {
    expect(studentBreadcrumbs("/", academies)).toEqual([{ label: "Home" }]);
    expect(studentBreadcrumbs("/courses", academies)).toEqual([{ label: "Home", href: "/" }, { label: "My courses" }]);
    expect(studentBreadcrumbs("/calendar", academies)).toEqual([{ label: "Home", href: "/" }, { label: "Calendar" }]);
    expect(studentBreadcrumbs("/learn/profile", academies)).toEqual([{ label: "Home", href: "/" }, { label: "Account" }]);
  });

  it("links items to their shared list filtered to the item's academy, never to an academy page", () => {
    const home = { label: "Home", href: "/" };
    expect(studentBreadcrumbs("/coding-heaven", academies)).toEqual([{ label: "Home" }]);
    expect(studentBreadcrumbs("/learn/academy/coding-heaven/assignments/123", academies)).toEqual([home, { label: "Assignments", href: "/assignments?academy=coding-heaven" }, { label: "Assignment" }]);
    expect(studentBreadcrumbs("/coding-heaven/exams/123", academies)).toEqual([home, { label: "Exams", href: "/exams?academy=coding-heaven" }, { label: "Exam" }]);
    expect(studentBreadcrumbs("/coding-heaven/lessons/123", academies)).toEqual([home, { label: "My courses", href: "/courses?academy=coding-heaven" }, { label: "Course" }]);
  });
});
