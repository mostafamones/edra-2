import { beforeEach, describe, expect, it, vi } from "vitest";

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const ASSIGNMENT = "22222222-2222-4222-8222-222222222222";
const STUDENT = "33333333-3333-4333-8333-333333333333";
const PART = "55555555-5555-4555-8555-555555555555";
const QUESTION = "66666666-6666-4666-8666-666666666666";
const CHOICE = "77777777-7777-4777-8777-777777777777";
const KEY = "44444444-4444-4444-8444-444444444444";

const state = vi.hoisted(() => ({ result: { data: null as unknown, error: null as unknown }, calls: [] as { name: string; args: unknown }[], role: "instructor" as string | null }));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({ cookieAuthority: async () => null }));

import type { StaffApiContext } from "@/lib/api/handler";
import {
  assignmentResponse, assignmentStateResponse, correctionResponse, createAssignmentResponse, marksResponse, patchMarksResponse, publicationResponse, resolutionResponse,
  updateAssignmentResponse, workResponse,
} from "./v1";

const chain = { select: () => chain, eq: () => chain, is: () => chain, maybeSingle: async () => ({ data: state.role ? { role: state.role } : null }) };
const context = {
  requestId: "req-1", origin: null, methods: "PATCH",
  authority: {
    userId: "user-1",
    db: { from: () => chain, rpc: async (name: string, args: unknown) => { state.calls.push({ name, args }); return state.result; } },
  },
} as unknown as StaffApiContext;

const recipient = (version: number, score = "7.50") => ({
  annual_student_record_id: STUDENT, full_name: "Amal", archived: false, group_name: "Nine A", student_code: "0001",
  work_status: "submitted", received_at: "2030-01-01T10:00:00Z", work_note: "", feedback: "", version,
  marks: [{ part_id: PART, kind: "mark", score, reason: null, from_answers: true }], marked_parts: 1, total: score, marking: "partial",
  answers: [{ question_id: QUESTION, part_id: PART, choice_id: null, score: "0" }],
  publication: null, publication_state: "unpublished",
});

const request = (body: unknown, key: string | null = KEY) => new Request("http://app.edra.localhost:3000/x", {
  method: "PATCH", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body),
});

beforeEach(() => { state.calls = []; state.result = { data: null, error: null }; state.role = "instructor"; });

describe("assignment marks API", () => {
  it("saves marks by student code and reports that the work was recorded", async () => {
    state.result = { data: { outcome: "saved", recipient: recipient(2), work_recorded: true, replayed: false }, error: null };
    const response = await patchMarksResponse(context, request({ student_id: " 0001 ", expected_version: 1, marks: [{ part_id: PART, score: "7.5" }] }), ACADEMY, ASSIGNMENT);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "saved", work_recorded: true, replayed: false, student: { version: 2, total: "7.50" } });
    expect(state.calls.at(-1)).toMatchObject({
      name: "save_assignment_marks",
      args: { p_code: "0001", p_record_id: null, p_expected_version: 1, p_key: KEY, p_changes: { marks: [{ part_id: PART, score: "7.5" }] } },
    });
  });

  it("returns the current row on a stale save and never overwrites it", async () => {
    state.result = { data: { outcome: "conflict", recipient: recipient(3, "9.00"), work_recorded: false, replayed: false }, error: null };
    const response = await patchMarksResponse(context, request({ annual_student_record_id: STUDENT, expected_version: 1, marks: [{ part_id: PART, score: "1" }] }), ACADEMY, ASSIGNMENT);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error.code).toBe("MARKS_CONFLICT");
    expect(body.error.details.current).toMatchObject({ version: 3, total: "9.00" });
  });

  it("requires an idempotency key and exactly one identifier", async () => {
    const marks = [{ part_id: PART, score: "1" }];
    expect((await patchMarksResponse(context, request({ annual_student_record_id: STUDENT, expected_version: 1, marks }, null), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await patchMarksResponse(context, request({ expected_version: 1, marks }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await patchMarksResponse(context, request({ student_id: "0001", annual_student_record_id: STUDENT, expected_version: 1, marks }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await patchMarksResponse(context, request({ annual_student_record_id: STUDENT, expected_version: 1, marks: [] }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await patchMarksResponse(context, request({ annual_student_record_id: STUDENT, expected_version: 1, marks, extra: true }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect(state.calls).toHaveLength(0);
  });

  it("maps domain errors to stable API codes", async () => {
    const cases: [string, number, string][] = [
      ["invalid_score", 422, "INVALID_SCORE"],
      ["unknown_part", 422, "UNKNOWN_PART"],
      ["not_recipient", 422, "NOT_A_RECIPIENT"],
      ["invalid_state", 409, "ASSIGNMENT_NOT_OPEN"],
      ["year_unavailable", 409, "YEAR_CLOSED"],
      ["student_code_not_found", 404, "STUDENT_CODE_NOT_FOUND"],
      ["idempotency_conflict", 409, "IDEMPOTENCY_CONFLICT"],
    ];
    for (const [message, status, code] of cases) {
      state.result = { data: null, error: { code: "P0001", message } };
      const response = await patchMarksResponse(context, request({ annual_student_record_id: STUDENT, expected_version: 1, marks: [{ part_id: PART, score: "1" }] }), ACADEMY, ASSIGNMENT);
      expect(response.status).toBe(status);
      expect((await response.json()).error.code).toBe(code);
    }
  });
});

describe("assignment student resolution", () => {
  it("resolves a code to its recipient without changing anything", async () => {
    state.result = { data: recipient(1), error: null };
    const response = await resolutionResponse(context, request({ student_id: "0001" }), ACADEMY, ASSIGNMENT);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ student: { annual_student_record_id: STUDENT, student_code: "0001", full_name: "Amal" } });
    expect(state.calls.at(-1)?.name).toBe("resolve_assignment_student");
  });

  it("refuses ambiguous and retired codes", async () => {
    state.result = { data: null, error: { code: "P0001", message: "student_code_ambiguous" } };
    expect((await resolutionResponse(context, request({ student_id: "0001" }), ACADEMY, ASSIGNMENT)).status).toBe(409);
    expect((await resolutionResponse(context, request({}), ACADEMY, ASSIGNMENT)).status).toBe(400);
  });
});

describe("assignment answers, search and announcement API", () => {
  it("saves per-question answers without part marks and returns saved answers", async () => {
    state.result = { data: { outcome: "saved", recipient: recipient(2), work_recorded: true, replayed: false }, error: null };
    const response = await patchMarksResponse(context, request({
      annual_student_record_id: STUDENT, expected_version: 1,
      answers: [{ question_id: QUESTION, choice_id: null }, { question_id: CHOICE, score: "1.5" }, { question_id: PART, clear: true }],
    }), ACADEMY, ASSIGNMENT);
    expect(response.status).toBe(200);
    expect((await response.json()).student.answers).toEqual([{ question_id: QUESTION, part_id: PART, choice_id: null, score: "0" }]);
    expect(state.calls.at(-1)?.args).toMatchObject({ p_changes: { marks: [], answers: [
      { question_id: QUESTION, choice_id: null }, { question_id: CHOICE, score: "1.5" }, { question_id: PART, clear: true },
    ] } });
  });

  it("preserves optional eligibility and ended requirements in the native-facing rows", async () => {
    state.result = { data: { total: 2, items: [
      { ...recipient(1), required: false, eligible: true, requirement_ended_at: null, requirement_source: "late_eligibility", cohort_revision: null },
      { ...recipient(2), required: true, eligible: false, requirement_ended_at: "2026-10-19T10:00:00Z", requirement_source: "required_cohort", cohort_revision: 1 },
    ] }, error: null };
    const response = await marksResponse(context, ACADEMY, ASSIGNMENT, new URLSearchParams());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.students).toMatchObject([
      { required: false, eligible: true, requirement_source: "late_eligibility", cohort_revision: null },
      { required: true, eligible: false, requirement_ended_at: "2026-10-19T10:00:00Z", cohort_revision: 1 },
    ]);
  });

  it("refuses mixed or duplicate answer edits before the database", async () => {
    const bad = [
      [{ question_id: QUESTION, choice_id: CHOICE, score: "1" }],
      [{ question_id: QUESTION, clear: false }],
      [{ question_id: QUESTION, choice_id: CHOICE }, { question_id: QUESTION, clear: true }],
    ];
    for (const answers of bad) {
      expect((await patchMarksResponse(context, request({ annual_student_record_id: STUDENT, expected_version: 1, answers }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    }
    expect(state.calls).toHaveLength(0);
  });

  it("passes the search to the database so totals cover every match", async () => {
    state.result = { data: { total: 120, items: [recipient(1)] }, error: null };
    const response = await marksResponse(context, ACADEMY, ASSIGNMENT, new URLSearchParams({ search: "am", limit: "1", offset: "50" }));
    expect(response.status).toBe(200);
    expect((await response.json()).total).toBe(120);
    expect(state.calls.at(-1)?.args).toMatchObject({ p_search: "am", p_limit: 1, p_offset: 50 });
  });

  it("announces a selection and rejects the whole selection with per-student reasons", async () => {
    const items = [{ annual_student_record_id: STUDENT, expected_version: 2 }];
    state.result = { data: { outcome: "published", results: [{ annual_student_record_id: STUDENT, outcome: "corrected", revision: 2 }], replayed: true }, error: null };
    const published = await publicationResponse(context, request({ items }), ACADEMY, ASSIGNMENT);
    expect(published.status).toBe(200);
    expect(await published.json()).toEqual({ outcome: "published", replayed: true, results: [{ annual_student_record_id: STUDENT, outcome: "corrected", revision: 2 }] });
    expect(state.calls.at(-1)).toMatchObject({ name: "publish_assignment_results", args: { p_key: KEY, p_items: items } });

    state.result = { data: { outcome: "rejected", failures: [{ annual_student_record_id: STUDENT, reason: "stale" }] }, error: null };
    const rejected = await publicationResponse(context, request({ items }), ACADEMY, ASSIGNMENT);
    expect(rejected.status).toBe(409);
    expect((await rejected.json()).error).toMatchObject({ code: "PUBLICATION_REJECTED", details: { failures: [{ annual_student_record_id: STUDENT, reason: "stale" }] } });
  });

  it("requires a key and unique items to announce", async () => {
    state.calls = [];
    const items = [{ annual_student_record_id: STUDENT, expected_version: 2 }];
    expect((await publicationResponse(context, request({ items }, null), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await publicationResponse(context, request({ items: [...items, ...items] }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await publicationResponse(context, request({ items: [] }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect(state.calls).toHaveLength(0);
  });
});

describe("assignment authoring API", () => {
  const YEAR = "88888888-8888-4888-8888-888888888888";
  const doc = (extra: Record<string, unknown> = {}) => ({
    id: ASSIGNMENT, academy_id: ACADEMY, academic_year_id: YEAR, title: "Fractions", instructions: "", audience: "level", level_id: "g9", track_id: null, group_ids: [],
    due_at: null, state: "active", max_score: "2.00", part_count: 1, recipient_count: 0, version: 1, created_by: "user-1", created_at: "2030-01-01T10:00:00Z",
    updated_by: "user-1", updated_at: "2030-01-01T10:00:00Z", published_at: null, closed_at: null, archived_at: null, year_open: true, has_activity: false, ready: true,
    parts: [], ...extra,
  });
  const draft = {
    title: "Fractions", instructions: "", audience: "level", level_id: "g9", track_id: null, group_ids: [], due_at: "2030-01-08T08:00:00Z",
    parts: [{ title: "Answers", instructions: "", kind: "answer_sheet", questions: [{ prompt: "1", max_score: "1", choices: [{ label: "A", is_correct: true }, { label: "B", is_correct: false }] }] }],
  };
  const post = (body: unknown) => new Request("http://app.edra.localhost:3000/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("creates with the client's id from a snake_case draft and answers a retried creation", async () => {
    state.result = { data: doc(), error: null };
    const created = await createAssignmentResponse(context, post({ assignment_id: ASSIGNMENT, academic_year_id: YEAR, draft }), ACADEMY);
    expect(created.status).toBe(201);
    expect(state.calls.at(-1)).toMatchObject({ name: "create_assignment", args: { p_assignment_id: ASSIGNMENT, p_academic_year_id: YEAR, p_draft: {
      title: "Fractions", due_at: "2030-01-08T08:00:00Z", parts: [{ kind: "answer_sheet", questions: [{ prompt: "1", max_score: "1", choices: [{ label: "A", is_correct: true }, { label: "B", is_correct: false }] }] }],
    } } });
    state.result = { data: { ...doc(), replayed: true }, error: null };
    expect((await createAssignmentResponse(context, post({ assignment_id: ASSIGNMENT, academic_year_id: YEAR, draft }), ACADEMY)).status).toBe(201);
  });

  it("preserves create conflicts without reading a different creator's assignment", async () => {
    state.result = { data: null, error: { code: "P0001", message: "idempotency_conflict" } };
    const response = await createAssignmentResponse(context, post({ assignment_id: ASSIGNMENT, academic_year_id: YEAR, draft }), ACADEMY);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "IDEMPOTENCY_CONFLICT" } });
    expect(state.calls.at(-1)?.name).toBe("create_assignment");
  });

  it("refuses typed essays on create and invalid drafts before the database", async () => {
    const typed = { ...draft, parts: [{ title: "Essay", instructions: "", kind: "file_upload", response_mode: "typed", questions: [{ prompt: "Write", max_score: "5" }] }] };
    expect((await createAssignmentResponse(context, post({ assignment_id: ASSIGNMENT, academic_year_id: YEAR, draft: typed }), ACADEMY)).status).toBe(400);
    expect((await createAssignmentResponse(context, post({ assignment_id: ASSIGNMENT, academic_year_id: YEAR, draft: { ...draft, audience: "groups" } }), ACADEMY)).status).toBe(400);
    expect(state.calls).toHaveLength(0);
  });

  it("saves edits against the version read and maps conflicts and locks", async () => {
    const patch = (body: unknown) => new Request("http://app.edra.localhost:3000/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    state.result = { data: doc({ version: 2 }), error: null };
    expect((await updateAssignmentResponse(context, patch({ expected_version: 1, draft }), ACADEMY, ASSIGNMENT)).status).toBe(200);
    expect(state.calls.at(-1)).toMatchObject({ name: "update_assignment", args: { p_expected_version: 1 } });
    state.result = { data: null, error: { code: "P0001", message: "assignment_conflict" } };
    expect((await updateAssignmentResponse(context, patch({ expected_version: 1, draft }), ACADEMY, ASSIGNMENT)).status).toBe(409);
    state.result = { data: null, error: { code: "P0001", message: "structure_locked" } };
    const locked = await updateAssignmentResponse(context, patch({ expected_version: 2, draft }), ACADEMY, ASSIGNMENT);
    expect(locked.status).toBe(400);
    expect(await locked.json()).toMatchObject({ error: { message: expect.stringContaining("locked once marking starts") } });
  });

  it("runs managers' lifecycle actions and refuses others", async () => {
    state.result = { data: doc({ state: "closed", version: 2 }), error: null };
    const closed = await assignmentStateResponse(context, post({ expected_version: 1, action: "close" }), ACADEMY, ASSIGNMENT);
    expect(await closed.json()).toMatchObject({ state: "closed" });
    expect(state.calls.at(-1)).toMatchObject({ name: "change_assignment_state", args: { p_action: "close", p_expected_version: 1 } });
    state.result = { data: null, error: { code: "P0001", message: "forbidden" } };
    expect((await assignmentStateResponse(context, post({ expected_version: 2, action: "archive" }), ACADEMY, ASSIGNMENT)).status).toBe(403);
    expect((await assignmentStateResponse(context, post({ expected_version: 2, action: "publish" }), ACADEMY, ASSIGNMENT)).status).toBe(400);
  });
});

describe("assignment scoring corrections and work status API", () => {
  const YEAR = "88888888-8888-4888-8888-888888888888";
  const doc = (extra: Record<string, unknown> = {}) => ({
    id: ASSIGNMENT, academy_id: ACADEMY, academic_year_id: YEAR, title: "Fractions", instructions: "", audience: "level", level_id: "g9", track_id: null, group_ids: [],
    due_at: null, state: "active", max_score: "2.00", part_count: 1, recipient_count: 3, version: 4, scoring_revision: 2, created_by: "user-1", created_at: "2030-01-01T10:00:00Z",
    updated_by: "user-1", updated_at: "2030-01-01T10:00:00Z", published_at: null, closed_at: null, archived_at: null, year_open: true, has_activity: true, ready: true,
    parts: [], ...extra,
  });
  const post = (body: unknown, key: string | null = KEY) => new Request("http://app.edra.localhost:3000/x", {
    method: "POST", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body),
  });

  it("offers corrections to managers once work has begun, never to instructors or before activity", async () => {
    state.result = { data: doc(), error: null };
    expect(await (await assignmentResponse(context, ACADEMY, ASSIGNMENT)).json()).toMatchObject({ actions: { mark: true, announce: true, correct: false } });
    state.role = "head_admin";
    expect(await (await assignmentResponse(context, ACADEMY, ASSIGNMENT)).json()).toMatchObject({ actions: { correct: true } });
    state.result = { data: doc({ has_activity: false }), error: null };
    expect(await (await assignmentResponse(context, ACADEMY, ASSIGNMENT)).json()).toMatchObject({ actions: { correct: false } });
    state.result = { data: doc({ year_open: false }), error: null };
    expect(await (await assignmentResponse(context, ACADEMY, ASSIGNMENT)).json()).toMatchObject({ actions: { mark: false, correct: false } });
  });

  it("corrects a key and excludes a question against the reviewed scoring revision", async () => {
    state.role = "admin";
    state.result = { data: { assignment: doc({ scoring_revision: 3 }) }, error: null };
    const corrected = await correctionResponse(context, post({ kind: "key", question_id: QUESTION, choice_id: CHOICE, expected_scoring_revision: 2 }), ACADEMY, ASSIGNMENT);
    expect(corrected.status).toBe(200);
    expect(await corrected.json()).toMatchObject({ scoring_revision: 3 });
    expect(state.calls.at(-1)).toEqual({ name: "correct_assignment_key", args: {
      p_academy_id: ACADEMY, p_assignment_id: ASSIGNMENT, p_question_id: QUESTION, p_choice_id: CHOICE, p_expected_scoring_revision: 2, p_key: KEY,
    } });
    await correctionResponse(context, post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 3 }), ACADEMY, ASSIGNMENT);
    expect(state.calls.at(-1)).toEqual({ name: "exclude_assignment_question", args: {
      p_academy_id: ACADEMY, p_assignment_id: ASSIGNMENT, p_question_id: QUESTION, p_expected_scoring_revision: 3, p_key: KEY,
    } });
  });

  it("refuses missing keys, incomplete bodies and structure edits before the database", async () => {
    expect((await correctionResponse(context, post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 1 }, null), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await correctionResponse(context, post({ kind: "key", question_id: QUESTION, expected_scoring_revision: 1 }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect((await correctionResponse(context, post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 1, prompt: "x" }), ACADEMY, ASSIGNMENT)).status).toBe(400);
    expect(state.calls).toHaveLength(0);
  });

  it("maps a changed basis, permissions and unavailable corrections to stable codes", async () => {
    const cases: [string, number, string][] = [
      ["stale_basis", 409, "ASSIGNMENT_CONFLICT"], ["forbidden", 403, "FORBIDDEN"], ["question_excluded", 400, "INVALID_REQUEST"],
      ["invalid_state", 409, "ASSIGNMENT_NOT_OPEN"], ["year_unavailable", 409, "YEAR_CLOSED"], ["idempotency_conflict", 409, "IDEMPOTENCY_CONFLICT"],
    ];
    for (const [message, status, code] of cases) {
      state.result = { data: null, error: { code: "P0001", message } };
      const response = await correctionResponse(context, post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 2 }), ACADEMY, ASSIGNMENT);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    state.role = null;
    expect((await correctionResponse(context, post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 2 }), ACADEMY, ASSIGNMENT)).status).toBe(403);
  });

  it("records work status against the version read and returns the current row on a stale version", async () => {
    state.result = { data: { outcome: "saved", recipient: recipient(3) }, error: null };
    const saved = await workResponse(context, post({ expected_version: 2, status: "missing", note: "Absent" }), ACADEMY, ASSIGNMENT, STUDENT);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ outcome: "saved", student: { version: 3 } });
    expect(state.calls.at(-1)).toEqual({ name: "record_assignment_work", args: {
      p_academy_id: ACADEMY, p_assignment_id: ASSIGNMENT, p_record_id: STUDENT, p_expected_version: 2, p_status: "missing", p_received_at: null, p_note: "Absent",
    } });
    state.result = { data: { outcome: "conflict", recipient: recipient(5) }, error: null };
    const stale = await workResponse(context, post({ expected_version: 2, status: "submitted" }), ACADEMY, ASSIGNMENT, STUDENT);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "MARKS_CONFLICT", details: { current: { version: 5 } } } });
  });

  it("refuses invalid work bodies and maps marked, closed and online-source refusals", async () => {
    expect((await workResponse(context, post({ expected_version: 2, status: "lost" }), ACADEMY, ASSIGNMENT, STUDENT)).status).toBe(400);
    expect((await workResponse(context, post({ expected_version: 2, status: "missing" }), ACADEMY, ASSIGNMENT, "not-a-record")).status).toBe(400);
    expect(state.calls).toHaveLength(0);
    const cases: [string, number, string][] = [["has_marks", 409, "HAS_MARKS"], ["assignment_closed", 409, "ASSIGNMENT_CLOSED"], ["source_locked", 409, "ASSIGNMENT_CONFLICT"]];
    for (const [message, status, code] of cases) {
      state.result = { data: null, error: { code: "P0001", message } };
      const response = await workResponse(context, post({ expected_version: 2, status: "excused" }), ACADEMY, ASSIGNMENT, STUDENT);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
  });
});
