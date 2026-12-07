import { expect, it } from "vitest";
import { learningError, learningLessonSchema, staffGrantInput, lessonInput } from "./types";

it("recognizes an ended session returned as an API error code", () => {
  expect(() => learningError({ code: "EDRA_SESSION_INACTIVE", message: "This session has ended or can only be used to set a new password. Sign in again." })).toThrow("Your session has ended. Sign in again.");
});

it("explains a required lesson order block", () => {
  expect(() => learningError({ message: "lesson_order_required" })).toThrow("Finish the earlier required lesson first.");
});

it("accepts Postgres UUID identities from the development academy without requiring UUID version bits", () => {
  const id = "12345678-1234-0234-1234-123456789abc";
  expect(lessonInput.parse({ academyId: id, lessonId: id })).toEqual({ academyId: id, lessonId: id });
  expect(staffGrantInput.safeParse({ academyId: id, lessonId: id, recordId: id, requestId: id, expectedGrantId: null, expectedRevision: 1 }).success).toBe(true);
  expect(learningLessonSchema.safeParse({ id, title: "Review", description: "", accessDays: 7, access: { status: "locked", expiresAt: null, grantId: null }, extensionAvailable: true, items: [{ id, title: "Notes", kind: "document", available: false, assessmentKind: null }] }).success).toBe(true);
  expect(lessonInput.safeParse({ academyId: "another-academy", lessonId: id }).success).toBe(false);
});
