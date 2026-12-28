import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const api = vi.hoisted(() => ({
  saveNote: vi.fn(), rpc: vi.fn(), adminRpc: vi.fn(), assignmentAcademy: vi.fn(), listMarks: vi.fn(), saveMarks: vi.fn(), recordWork: vi.fn(), createAssignment: vi.fn(),
  examAcademy: vi.fn(), getStudent: vi.fn(), listRecordConcerns: vi.fn(), readConcernRecords: vi.fn(), searchConcernRecords: vi.fn(), sendConcernRecords: vi.fn(),
}));
vi.mock("@/modules/concerns/records.server", () => ({
  listRecordConcerns: api.listRecordConcerns, readConcernRecords: api.readConcernRecords, searchConcernRecords: api.searchConcernRecords, sendConcernRecords: api.sendConcernRecords,
}));
vi.mock("@/modules/notes/server", () => ({ saveNote: api.saveNote }));
vi.mock("../service", () => ({ rpc: api.rpc, adminClient: () => ({ rpc: api.adminRpc }) }));
vi.mock("@/lib/supabase/membership", () => ({ academyMember: vi.fn(async () => ({ role: "instructor" })) }));
vi.mock("@/modules/assignments/server", () => ({
  assignmentAcademy: api.assignmentAcademy, getAssignment: vi.fn(), listAssignments: vi.fn(), listMarks: api.listMarks, saveMarks: api.saveMarks,
  recordWork: api.recordWork, createAssignment: api.createAssignment,
}));
vi.mock("@/modules/exams/server", () => ({ examAcademy: api.examAcademy, getExam: vi.fn(), getStudent: api.getStudent, listExams: vi.fn() }));

import { catalogue, OPERATIONS, runCommand } from "./commands";
import type { CliContext } from "./grants";

const academy = "c0000000-0000-4000-8000-000000000001";
const assignment = "a0000000-0000-4000-8000-000000000001";
const student = "b0000000-0000-4000-8000-000000000001";
const part = "d0000000-0000-4000-8000-000000000001";
const key = "e0000000-0000-4000-8000-000000000001";
const context = {
  config: { projectRef: "abcdefghijklmnopqrst" },
  grant: { id: "f0000000-0000-4000-8000-000000000001", developerId: "d1000000-0000-4000-8000-000000000001", runId: "e1000000-0000-4000-8000-000000000001",
    academyId: academy, academySlug: "code", academyName: "Code", expiresAt: "", tokenHash: "h".repeat(64), projectRef: "abcdefghijklmnopqrst" },
  authority: { userId: "d1000000-0000-4000-8000-000000000001", db: {} },
} as unknown as CliContext;
const row = (overrides: Record<string, unknown> = {}) => ({ recordId: student, version: 4, marks: [], answers: [], workStatus: "expected", markedParts: 0, ...overrides });
const save = (overrides: Record<string, unknown> = {}) => ({ assignmentId: assignment, studentRecordId: student, expectedVersion: 4, key, marks: [{ partId: part, score: "3" }], ...overrides });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.rpc.mockResolvedValue({ logical_id: "account:student:x" });
  api.assignmentAcademy.mockResolvedValue(academy);
  api.listMarks.mockResolvedValue({ ok: true, data: { total: 1, students: [row()] } });
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("catalogue", () => {
  it("lists every operation with a write flag and JSON input schema; writes carry an idempotency key or create identity", () => {
    const entries = catalogue();
    expect(entries.map((entry) => entry.name)).toEqual(Object.keys(OPERATIONS));
    for (const entry of entries) {
      expect(entry.input).toHaveProperty("type", "object");
      // Versioned commands (expectedVersion) refuse a stale retry; announcement-scope.set replaces the whole scope, so a retry is the same write.
      if (entry.writes && entry.name !== "announcement-scope.set") {
        expect(Object.keys((entry.input as { properties: object }).properties).some((name) => ["key", "assignmentId", "announcementId", "expectedVersion"].includes(name))).toBe(true);
      }
    }
    expect(entries.filter((entry) => entry.writes).map((entry) => entry.name).sort())
      .toEqual(["announcement-activity.set", "announcement-as.apply", "announcement-scope.set", "announcement.correct", "announcement.save", "announcement.withdraw",
        "assignment.create", "assignment.work", "avatar.set", "concern.message", "fixture.apply", "lesson.create", "marks.save", "note.create", "progress-retime.set", "progress-timeline.apply", "progress.set", "section-artwork.set", "shared-student.link"]);
  });
});

describe("runCommand", () => {
  it("refuses unknown operations, writes without apply and invalid input before any call", async () => {
    expect(await runCommand(context, "sql", {}, true)).toMatchObject({ ok: false, error: "unsupported_command" });
    expect(await runCommand(context, "__proto__", {}, true)).toMatchObject({ ok: false, error: "unsupported_command" });
    expect(await runCommand(context, "marks.save", save(), false)).toMatchObject({ ok: false, error: "apply_required" });
    expect(await runCommand(context, "marks.save", { ...save(), expectedVersion: 0 }, true)).toMatchObject({ ok: false, error: "invalid_request" });
    expect(api.saveMarks).not.toHaveBeenCalled();
  });

  it("validates section artwork against the bundled library before any call", async () => {
    const section = "d1111111-0000-4000-8000-000000000001";
    const set = (sections: unknown[]) => runCommand(context, "section-artwork.set", { sections, key }, true);
    expect(await set([{ sectionId: section, artwork: "physics/retired" }])).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await set([{ sectionId: section, artwork: null, color: "#2f6fe0" }])).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await set([{ sectionId: section, artwork: "physics/atom", color: "blue" }])).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await runCommand(context, "section-artwork.set", { sections: [{ sectionId: section, artwork: "physics/atom" }], key }, false)).toMatchObject({ ok: false, error: "apply_required" });
    expect(await runCommand(context, "artworks", {}, false)).toMatchObject({ ok: true, data: expect.arrayContaining([expect.objectContaining({ id: "physics/atom" })]) });
  });

  it("refuses unregistered students and assignments of another academy", async () => {
    api.rpc.mockResolvedValueOnce(null);
    expect(await runCommand(context, "marks.save", save(), true)).toMatchObject({ ok: false, error: "unregistered_student" });
    expect(api.rpc).toHaveBeenCalledWith(context.config, "dev_run_student", { p_run_id: context.grant.runId, p_record_id: student });
    api.assignmentAcademy.mockResolvedValueOnce("c9999999-0000-4000-8000-000000000001");
    expect(await runCommand(context, "marks.save", save(), true)).toMatchObject({ ok: false, error: "not_found" });
    api.examAcademy.mockResolvedValueOnce(null);
    expect(await runCommand(context, "exam.student", { examId: assignment, studentRecordId: student }, false)).toMatchObject({ ok: false, error: "not_found" });
    expect(api.saveMarks).not.toHaveBeenCalled();
  });

  it("previews a registered synthetic avatar target and requires apply for the write", async () => {
    api.rpc.mockResolvedValueOnce({ user_id: student, kind: "student" });
    api.adminRpc.mockResolvedValueOnce({ data: { outcome: "preview", account: "account:student:amal" }, error: null });
    expect(await runCommand(context, "avatar.preview", { account: "account:student:amal", imageBase64: null }, false))
      .toMatchObject({ ok: true, data: { outcome: "preview" } });
    expect(await runCommand(context, "avatar.set", { account: "account:student:amal", imageBase64: null, key }, false))
      .toMatchObject({ ok: false, error: "apply_required" });
  });

  it("requires explicit intent before a part mark replaces question-level entries", async () => {
    api.listMarks.mockResolvedValue({ ok: true, data: { total: 1, students: [row({ answers: [{ partId: part, questionId: key, choiceId: null, score: "1" }] })] } });
    const refused = await runCommand(context, "marks.save", save(), true);
    expect(refused).toMatchObject({ ok: false, error: "replaces_answers", parts: [part] });
    expect(api.saveMarks).not.toHaveBeenCalled();
    api.saveMarks.mockResolvedValueOnce({ ok: true, outcome: "saved", student: row(), workRecorded: true, replayed: false });
    expect(await runCommand(context, "marks.save", save({ replaceAnswers: true }), true)).toMatchObject({ ok: true, data: { outcome: "saved", workRecorded: true, replacedParts: [part] } });
  });

  it("saves through the domain as the developer with the version and key, and reports conflicts with the current row", async () => {
    api.saveMarks.mockResolvedValueOnce({ ok: true, outcome: "conflict", student: row({ version: 5 }), workRecorded: false, replayed: false });
    expect(await runCommand(context, "marks.save", save(), true)).toMatchObject({ ok: false, error: "conflict", key, current: { version: 5 } });
    expect(api.saveMarks).toHaveBeenCalledWith(expect.objectContaining({ academyId: academy, recordId: student, code: null, expectedVersion: 4, key }), context.authority);
    api.saveMarks.mockResolvedValueOnce({ ok: true, outcome: "unchanged", student: row(), workRecorded: false, replayed: true });
    expect(await runCommand(context, "marks.save", save(), true)).toMatchObject({ ok: true, data: { replayed: true, key } });
    api.saveMarks.mockResolvedValueOnce({ ok: false, code: "year_unavailable", message: "" });
    expect(await runCommand(context, "marks.save", save(), true)).toMatchObject({ ok: false, error: "year_unavailable" });
  });

  it("sends scoped operations the grant's token hash and project, previews without apply and maps database codes", async () => {
    api.adminRpc.mockResolvedValueOnce({ data: { outcome: "preview" }, error: null });
    const input = { studentRecordId: student, lessonId: assignment, state: "partial" };
    expect(await runCommand(context, "progress.preview", input, false)).toMatchObject({ ok: true, data: { outcome: "preview" } });
    expect(api.adminRpc).toHaveBeenCalledWith("dev_lesson_progress", expect.objectContaining({
      p_grant_id: context.grant.id, p_token_hash: context.grant.tokenHash, p_project_ref: "abcdefghijklmnopqrst", p_key: null, p_apply: false, p_state: "partial",
    }));
    api.adminRpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "busy" } });
    expect(await runCommand(context, "progress.set", { ...input, key }, true)).toMatchObject({ ok: false, error: "busy" });
    api.adminRpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "permission denied for table x" } });
    expect(await runCommand(context, "progress.set", { ...input, key }, true)).toMatchObject({ ok: false, error: "unavailable" });
  });

  it("logs writes with IDs and outcomes only", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    api.adminRpc.mockResolvedValueOnce({ data: { outcome: "applied", replayed: false }, error: null });
    await runCommand(context, "fixture.apply", { scenario: "paper-exam-partial", examId: assignment, studentRecordId: student, receivedAt: "2026-11-01T10:00:00Z", marks: [{ questionId: part, score: "2" }], key }, true);
    const [, payload] = info.mock.calls.at(-1)!;
    expect(payload).toMatchObject({ command: "dev_paper_exam_fixture", p_exam_id: assignment, p_record_id: student, outcome: "applied" });
    expect(JSON.stringify(payload)).not.toContain(context.grant.tokenHash);
    expect(payload).not.toHaveProperty("p_marks");
  });

  it("sends concern records as the developer, keyed by the message ID, and maps refusals", async () => {
    const concern = "c1000000-0000-4000-8000-000000000001";
    const records = [{ kind: "student", id: student }];
    expect(await runCommand(context, "concern.message", { concernId: concern, key, records: [] }, true)).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await runCommand(context, "concern.message", { concernId: concern, key, records: [{ kind: "quiz", id: student }] }, true)).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await runCommand(context, "concern.message", { concernId: concern, key, records }, false)).toMatchObject({ ok: false, error: "apply_required" });
    expect(api.sendConcernRecords).not.toHaveBeenCalled();
    api.sendConcernRecords.mockResolvedValueOnce({ ok: true, message: { id: key, seq: 4, records: [{ ...records[0], label: "Amal" }] } });
    expect(await runCommand(context, "concern.message", { concernId: concern, key, records }, true)).toEqual({ ok: true, data: { messageId: key, seq: 4, records: [{ ...records[0], label: "Amal" }] } });
    expect(api.sendConcernRecords).toHaveBeenCalledWith({ academyId: academy, concernId: concern, messageId: key, body: null, records }, context.authority);
    api.sendConcernRecords.mockResolvedValueOnce({ ok: false, code: "record_unavailable", message: "x" });
    expect(await runCommand(context, "concern.message", { concernId: concern, key, records }, true)).toMatchObject({ ok: false, error: "record_unavailable" });
    api.searchConcernRecords.mockResolvedValueOnce({ ok: false, code: "forbidden", message: "x" });
    expect(await runCommand(context, "records.search", { concernId: concern, kind: "assessment" }, false)).toMatchObject({ ok: false, error: "forbidden" });
    expect(api.searchConcernRecords).toHaveBeenCalledWith(academy, concern, "assessment", "", context.authority);
  });
});

it("limits note fixtures to registered students and uses the developer's authority", async () => {
  const input = { studentRecordId: student, key, body: "Synthetic observation" };
  api.rpc.mockResolvedValueOnce(null);
  expect(await runCommand(context, "note.create", input, true)).toMatchObject({ error: "unregistered_student" });
  expect(api.saveNote).not.toHaveBeenCalled();
  api.saveNote.mockResolvedValueOnce(null);
  expect(await runCommand(context, "note.create", input, true)).toMatchObject({ ok: true });
  expect(api.saveNote).toHaveBeenCalledWith({ academyId: academy, id: key, note: {
    studentId: student, body: input.body, sessionId: null, student: false, parent: false, records: [],
  } }, context.authority);
});

it("validates shared-student source academies against the grant and forwards scoped link args", async () => {
  const sourceRun = "e2000000-0000-4000-8000-000000000002";
  const sourceAcademyId = "c2000000-0000-4000-8000-000000000002";
  const groupId = "a2000000-0000-4000-8000-000000000002";
  const multiContext = {
    ...context,
    academies: [
      { id: academy, slug: "code", name: "Code", runId: context.grant.runId },
      { id: sourceAcademyId, slug: "legacy", name: "Legacy", runId: sourceRun },
    ],
  } as unknown as CliContext;

  const baseInput = { sourceAcademy: "legacy", sourceStudentRecordId: student, levelId: "preparatory-3", primaryGroupId: groupId };
  expect(await runCommand(multiContext, "shared-student.link", { ...baseInput, key }, false)).toMatchObject({ ok: false, error: "apply_required" });
  expect(await runCommand(multiContext, "shared-student.preview", { ...baseInput, sourceAcademy: "other" }, false)).toMatchObject({ ok: false, error: "academy_unavailable" });
  expect(await runCommand(multiContext, "shared-student.preview", { ...baseInput, sourceAcademy: "code" }, false)).toMatchObject({ ok: false, error: "same_academy" });

  api.adminRpc.mockResolvedValueOnce({ data: { outcome: "preview", logicalId: "account:student:shared-01" }, error: null });
  expect(await runCommand(multiContext, "shared-student.preview", { ...baseInput, logicalId: "account:student:shared-01" }, false)).toMatchObject({ ok: true, data: { outcome: "preview" } });
  expect(api.adminRpc).toHaveBeenCalledWith("dev_shared_student_link", expect.objectContaining({
    p_grant_id: context.grant.id, p_source_run_id: sourceRun, p_source_record_id: student,
    p_logical_id: "account:student:shared-01", p_level_id: "preparatory-3", p_primary_group_id: groupId, p_apply: false,
  }));

  api.adminRpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "existing_student" } });
  expect(await runCommand(multiContext, "shared-student.link", { ...baseInput, key }, true)).toMatchObject({ ok: false, error: "existing_student" });
});
