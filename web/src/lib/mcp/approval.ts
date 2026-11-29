import { z } from "zod";
const id = z.guid();
const version = z.number().int().min(0).max(2147483647);
const selection = z.array(z.strictObject({ annual_student_record_id: id, expected_version: version.min(1) })).min(1).max(500)
  .refine(items => new Set(items.map(item => item.annual_student_record_id)).size === items.length, "Select each student only once.");

export const attendanceApproval = z.strictObject({
  kind: z.literal("publish_attendance"), idempotency_key: id, session_id: id, expected_revision: version,
});
export const lessonApproval = z.strictObject({
  kind: z.literal("publish_lesson"), idempotency_key: id, lesson_id: id, expected_version: version.min(1),
});
export const resultsApproval = z.strictObject({
  kind: z.literal("publish_assignment_results"), idempotency_key: id, assignment_id: id, items: selection,
});
export const approvalInput = z.discriminatedUnion("kind", [attendanceApproval, lessonApproval, resultsApproval]);
export type ApprovalInput = z.output<typeof approvalInput>;
export type Approval = {
  id: string;
  connectionId: string;
  academyId: string;
  academyName: string;
  academySlug: string;
  clientName: string;
  subject: string;
  payload: ApprovalInput;
  expiresAt: number;
};