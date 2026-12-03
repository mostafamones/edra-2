import { describe, expect, it } from "vitest";

import {
  ASSESSMENT_PATHS,
  STAFF_CREATE_ITEMS,
  STAFF_MANAGEMENT_NAV,
  STUDENT_GROUPS,
  allStaffItems,
  attendsInPerson,
  allStudentItems,
  canViewStaffItem,
  findStaffItem,
  findStudentItem,
} from "./manifest";

describe("portal navigation manifest", () => {
  it("gives every staff and student destination a distinct route and validates previews when present", () => {
    for (const [prefix, items] of [["/app", allStaffItems()], ["/learn", allStudentItems()]] as const) {
      const paths = items.map((item) => item.href);
      expect(new Set(paths).size).toBe(paths.length);
      for (const item of items) {
        expect(item.href === prefix || item.href.startsWith(`${prefix}/`)).toBe(true);
        if (item.preview) {
          expect(item.preview.title.length).toBeGreaterThan(0);
          expect(item.preview.purpose.length).toBeGreaterThan(0);
          expect(item.preview.sections.length).toBeGreaterThanOrEqual(3);
        }
        expect(prefix === "/app" ? findStaffItem(item.href) : findStudentItem(item.href)).toBe(item);
      }
    }
    for (const href of ["/app/students?groups=open", "/app/schedules", "/app/schedules?create=open", "/app/attendance", "/app/attendance/new", "/app/students", "/app/students/new", "/app/manage/bookings"]) {
      expect(findStaffItem(href)?.preview).toBeUndefined();
    }
  });

  it("keeps restricted staff sections out of Instructor navigation", () => {
    for (const href of ["/app/manage/notifications", "/app/manage/integrations", "/app/question-bank"]) {
      const item = findStaffItem(href);
      expect(item).toBeDefined();
      expect(canViewStaffItem(item!, "instructor")).toBe(false);
      expect(canViewStaffItem(item!, "owner")).toBe(true);
      expect(canViewStaffItem(item!, "head_admin")).toBe(true);
      expect(canViewStaffItem(item!, "admin")).toBe(true);
    }
  });

  it("lets instructors reach coupon generation without granting type-management permissions", () => {
    expect(canViewStaffItem(findStaffItem("/app/manage/access")!, "instructor")).toBe(true);
    expect(canViewStaffItem(findStaffItem("/app/manage/access")!, null)).toBe(false);
  });

  it("gives staff one Assessments destination and keeps student work pages separate", () => {
    expect(findStaffItem("/app/assessments")?.label).toBe("Assessments");
    for (const href of ["/app/assignments", "/app/quizzes", "/app/exams"]) expect(findStaffItem(href)).toBeUndefined();
    expect(ASSESSMENT_PATHS).toEqual(["/app/assessments", "/app/assignments", "/app/quizzes", "/app/exams"]);
    expect(STAFF_CREATE_ITEMS.filter((item) => ["assignments", "quizzes", "exams"].includes(item.icon)).map((item) => item.href))
      .toEqual(["/app/assignments/new", "/app/exams/new"]);
    for (const href of ["/learn/assignments", "/learn/exams"]) expect(findStudentItem(href)).toBeDefined();
    expect(findStudentItem("/learn/quizzes")).toBeUndefined();
  });

  it("gives students one flat list of working pages, Account staying in the footer", () => {
    expect(STUDENT_GROUPS.length).toBe(1);
    expect(STUDENT_GROUPS[0].items.map((item) => item.label)).toEqual(["Home", "Calendar", "My courses", "Discover", "Assignments", "Exams", "Results", "Attendance"]);
    expect(STUDENT_GROUPS[0].items.some((item) => item.preview || item.placeholder)).toBe(false);
  });

  it("hides Attendance unless some academy has an in-person record", () => {
    expect(attendsInPerson([{ participationType: "online_only" }, { participationType: null }])).toBe(false);
    expect(attendsInPerson([{ participationType: "online_only" }, { participationType: "in_person" }])).toBe(true);
    expect(allStudentItems(false).some((item) => item.label === "Attendance")).toBe(false);
    expect(allStudentItems(true).some((item) => item.label === "Attendance")).toBe(true);
  });

  it("lists every settings entry once, resolvable and with the agreed visibility", () => {
    const entries = STAFF_MANAGEMENT_NAV.flatMap((group) => group.items);
    expect(entries.map((entry) => entry.label)).toEqual(["Profile", "Structure", "Team", "Ownership", "Students", "Registrations", "Coupons", "Parent notifications", "Message log", "Integrations", "Account", "Membership"]);
    for (const entry of entries) expect(findStaffItem(entry.href)).toBeDefined();
    const ownership = findStaffItem("/app/manage/ownership")!;
    expect(canViewStaffItem(ownership, "owner")).toBe(true);
    for (const role of ["head_admin", "admin", "instructor"] as const) expect(canViewStaffItem(ownership, role)).toBe(false);
    expect(canViewStaffItem(findStaffItem("/app/manage/membership")!, "instructor")).toBe(true);
  });
});
