import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
});

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const EXAM = "22222222-2222-4222-8222-222222222222";
const RECORD = "33333333-3333-4333-8333-333333333333";
const QUESTION = "44444444-4444-4444-8444-444444444444";
const CHOICE = "55555555-5555-4555-8555-555555555555";
const KEY = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const state = vi.hoisted(() => ({
  role: "instructor" as string | null,
  examAcademy: null as string | null,
  codes: false,
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  calls: [] as [string, unknown][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token !== "aaa.bbb.ccc" ? null : {
    userId: "user-1",
    db: {
      rpc: async (name: string, args: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push([name, args]);
        return state.rpc[name] ?? { data: null, error: null };
      },
      from: (table: string) => {
        const chain: Record<string, unknown> = {};
        for (const name of ["select", "eq", "is"]) chain[name] = () => chain;
        chain.maybeSingle = async () => ({
          data: table === "exams" ? (state.examAcademy ? { academy_id: state.examAcademy } : null)
            : table === "academy_memberships" ? (state.role ? { role: state.role } : null)
            : table === "student_code_settings" ? { enabled: state.codes } : null,
          error: null,
        });
        return chain;
      },
    },
  },
  cookieAuthority: async () => null,
}));

import * as work from "@/lib/api/adapters/v1/exams/[examId]/work/handler.server";
import * as academyExams from "@/lib/api/adapters/v1/academies/[academyId]/exams/handler.server";
import * as examRoute from "@/lib/api/adapters/v1/exams/[examId]/handler.server";

const base = `http://app.edra.localhost:3000/api/v1/exams/${EXAM}`;
const p = { examId: EXAM, recordId: RECORD };
const send = (method: string, path: string, body: unknown, key: string | null = KEY) => new Request(`${base}${path}`, {
  method, body: JSON.stringify(body),
  headers: { authorization: "Bearer aaa.bbb.ccc", "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
});
const args = (name: string) => state.calls.find((c) => c[0] === name)?.[1] as Record<string, unknown> | undefined;
const raise = (message: string) => ({ data: null, error: { code: "P0001", message } });
const row = (extra: Record<string, unknown> = {}) => ({
  annual_student_record_id: RECORD, full_name: "Amal Hassan", archived: false, group_name: "Nine A", student_code: "0042", eligible: true, version: 2,
  attempt: null, physical_draft: { version: 1, updated_at: "2026-12-15T10:00:00Z", answered: 1 }, submission: null, result: null, feedback: "",
  publication: null, publication_state: "unpublished", solutions_qualified: false, updated_at: "2026-12-15T10:00:00Z", ...extra,
});

beforeEach(() => {
  state.role = "instructor";
  state.examAcademy = ACADEMY;
  state.codes = false;
  state.rpc = {};
  state.calls = [];
});

describe("staff exam marking over bearer tokens", () => {
  it("reads one student's marking detail", async () => {
    state.rpc.get_exam_student = { data: { student: row(), detail: {
      questions: [{ question_id: QUESTION, number: 1, kind: "question_sheet", max_score: "1.00", excluded: false, online_answer: null,
        physical_answer: { choice_id: CHOICE }, submitted_answer: null, mark: null, score: null }],
      departures: [], publications: [],
    } }, error: null };
    const response = await work.student.GET(new Request(`${base}/students/${RECORD}`, { headers: { authorization: "Bearer aaa.bbb.ccc" } }), p);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.student).toMatchObject({ annual_student_record_id: RECORD, version: 2, physical_draft: { answered: 1 } });
    expect(body.detail.questions[0]).toMatchObject({ question_id: QUESTION, physical_answer: { choice_id: CHOICE } });
    expect(args("get_exam_student")).toEqual({ p_academy_id: ACADEMY, p_exam_id: EXAM, p_record_id: RECORD });
  });

  it("saves physical answers with the Idempotency-Key as the database key and reports a replay", async () => {
    state.rpc.save_exam_physical_draft = { data: { outcome: "saved", student: row({ version: 3 }), replayed: true }, error: null };
    const response = await work.physicalAnswers.PATCH(send("PATCH", `/students/${RECORD}/physical-answers`, { expected_version: 2, answers: [{ question_id: QUESTION, choice_id: null }] }), p);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "saved", replayed: true, student: { version: 3 } });
    expect(args("save_exam_physical_draft")).toEqual({
      p_academy_id: ACADEMY, p_exam_id: EXAM, p_record_id: RECORD, p_expected_version: 2, p_answers: [{ question_id: QUESTION, choice_id: null }], p_key: KEY,
    });
  });

  it("requires an Idempotency-Key and a valid body before any command", async () => {
    expect((await work.confirmation.POST(send("POST", `/students/${RECORD}/confirmation`, { expected_version: 1 }, null), p)).status).toBe(400);
    expect((await work.marks.PATCH(send("PATCH", `/students/${RECORD}/marks`, { expected_version: 1, marks: [] }), p)).status).toBe(400);
    expect((await work.physicalAnswers.PATCH(send("PATCH", `/students/${RECORD}/physical-answers`, {
      expected_version: 1, answers: [{ question_id: QUESTION, choice_id: null }, { question_id: QUESTION, choice_id: CHOICE }],
    }), p)).status).toBe(400);
    expect(state.calls).toEqual([]);
  });

  it("returns the current row on a version conflict and maps source conflicts and closed years", async () => {
    state.rpc.confirm_exam_physical = { data: { outcome: "conflict", student: row({ version: 5 }) }, error: null };
    const stale = await work.confirmation.POST(send("POST", `/students/${RECORD}/confirmation`, { expected_version: 2 }), p);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "EXAM_CONFLICT", details: { reason: "conflict", current: { version: 5 } } } });
    state.rpc.confirm_exam_physical = { data: { outcome: "source_conflict", student: row() }, error: null };
    expect(await (await work.confirmation.POST(send("POST", `/students/${RECORD}/confirmation`, { expected_version: 2 }), p)).json())
      .toMatchObject({ error: { code: "EXAM_CONFLICT", details: { reason: "source_conflict" } } });
    state.rpc.confirm_exam_physical = raise("year_unavailable");
    expect((await work.confirmation.POST(send("POST", `/students/${RECORD}/confirmation`, { expected_version: 2 }), p)).status).toBe(409);
  });

  it("saves marks and refuses invalid scores and missing work with the web message", async () => {
    state.rpc.save_exam_marks = { data: { outcome: "saved", student: row({ version: 4 }) }, error: null };
    const ok = await work.marks.PATCH(send("PATCH", `/students/${RECORD}/marks`, { expected_version: 3, marks: [{ question_id: QUESTION, score: "1.5" }], feedback: "Good" }), p);
    expect(ok.status).toBe(200);
    expect(args("save_exam_marks")).toMatchObject({ p_expected_version: 3, p_changes: { marks: [{ question_id: QUESTION, score: "1.5" }], feedback: "Good" }, p_key: KEY });
    state.rpc.save_exam_marks = raise("invalid_score");
    expect((await work.marks.PATCH(send("PATCH", `/students/${RECORD}/marks`, { expected_version: 3, marks: [{ question_id: QUESTION, score: "9" }] }), p)).status).toBe(422);
    state.rpc.save_exam_marks = raise("not_submitted");
    const none = await work.marks.PATCH(send("PATCH", `/students/${RECORD}/marks`, { expected_version: 3, feedback: "x" }), p);
    expect(none.status).toBe(422);
    expect(await none.json()).toMatchObject({ error: { code: "EXAM_REJECTED", message: "This student has no accepted work to mark yet." } });
  });

  it("announces all or nothing and lists failures of a rejected selection", async () => {
    state.rpc.announce_exam_results = { data: { outcome: "published", results: [{ annual_student_record_id: RECORD, outcome: "corrected", revision: 2 }] }, error: null };
    const body = { expected_scoring_revision: 1, items: [{ annual_student_record_id: RECORD, expected_version: 4 }] };
    const ok = await work.publications.POST(send("POST", "/results/publications", body), { examId: EXAM });
    expect(await ok.json()).toEqual({ outcome: "published", replayed: false, results: [{ annual_student_record_id: RECORD, outcome: "corrected", revision: 2 }] });
    expect(args("announce_exam_results")).toEqual({
      p_academy_id: ACADEMY, p_exam_id: EXAM, p_expected_scoring_revision: 1, p_key: KEY, p_items: [{ annual_student_record_id: RECORD, expected_version: 4 }],
    });
    state.rpc.announce_exam_results = { data: { outcome: "rejected", failures: [{ annual_student_record_id: RECORD, reason: "incomplete" }] }, error: null };
    const rejected = await work.publications.POST(send("POST", "/results/publications", body), { examId: EXAM });
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ error: { code: "PUBLICATION_REJECTED", details: { failures: [{ annual_student_record_id: RECORD, reason: "incomplete" }] } } });
    state.rpc.announce_exam_results = raise("stale_basis");
    expect((await work.publications.POST(send("POST", "/results/publications", body), { examId: EXAM })).status).toBe(409);
  });

  it("hides foreign exams, refuses non-members and unauthenticated callers", async () => {
    state.examAcademy = null;
    expect((await work.marks.PATCH(send("PATCH", `/students/${RECORD}/marks`, { expected_version: 3, feedback: "x" }), p)).status).toBe(404);
    state.examAcademy = ACADEMY;
    state.role = null;
    expect((await work.marks.PATCH(send("PATCH", `/students/${RECORD}/marks`, { expected_version: 3, feedback: "x" }), p)).status).toBe(403);
    expect((await work.student.GET(new Request(`${base}/students/${RECORD}`), p)).status).toBe(401);
    expect(state.calls).toEqual([]);
  });
});

const YEAR = "66666666-6666-4666-8666-666666666666";
const examDoc = (extra: Record<string, unknown> = {}) => ({
  id: EXAM, academy_id: ACADEMY, academic_year_id: YEAR, title: "Fractions", instructions: "", solution_notes: "", audience: "level", level_id: "g9", track_id: null,
  group_ids: [], time_limit_minutes: 30, opens_at: null, closes_at: null, actual_closes_at: null, max_score: "1.00", effective_max_score: "1.00", question_count: 1,
  version: 1, scoring_revision: 1, work_started_at: null, structure_locked_at: null, created_at: "2026-12-15T10:00:00Z", updated_at: "2026-12-15T10:00:00Z",
  archived_at: null, year_open: true, ready: true, issues: [], phase: "ready", server_now: "2026-12-15T10:00:00Z", corrections: [], parts: [], ...extra,
});
const draft = {
  title: "Fractions", instructions: "", solution_notes: "", audience: "level", level_id: "g9", track_id: null, group_ids: [], time_limit_minutes: 30,
  parts: [{ title: "Choices", instructions: "", kind: "question_sheet", questions: [{ prompt: "1/2 + 1/4?", model_answer: "", max_score: "1", choices: [{ label: "3/4", is_correct: true }, { label: "2/6", is_correct: false }] }] }],
};
const academyRequest = (method: string, body: unknown) => new Request(`http://app.edra.localhost:3000/api/v1/academies/${ACADEMY}/exams`, {
  method, body: JSON.stringify(body), headers: { authorization: "Bearer aaa.bbb.ccc", "content-type": "application/json" },
});

describe("staff exam code resolution over bearer tokens", () => {
  const resolve = (body: unknown) => work.resolution.POST(send("POST", "/student-resolution", body, null), { examId: EXAM });

  it("resolves a code to the student's marking document without an Idempotency-Key", async () => {
    state.rpc.resolve_exam_student = { data: { student: row(), detail: { questions: [], departures: [], publications: [] } }, error: null };
    const response = await resolve({ student_id: " 0042 " });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ student: { annual_student_record_id: RECORD, student_code: "0042" }, detail: { questions: [] } });
    expect(args("resolve_exam_student")).toEqual({ p_academy_id: ACADEMY, p_exam_id: EXAM, p_code: " 0042 " });
  });

  it("maps code refusals and students outside the roster, and refuses invalid bodies before any call", async () => {
    const cases: [string, number, string][] = [
      ["student_code_not_found", 404, "STUDENT_CODE_NOT_FOUND"], ["student_code_retired", 409, "STUDENT_CODE_RETIRED"],
      ["student_code_ambiguous", 409, "STUDENT_CODE_AMBIGUOUS"], ["student_codes_disabled", 409, "STUDENT_CODES_DISABLED"], ["not_eligible", 422, "NOT_A_RECIPIENT"],
    ];
    for (const [message, status, code] of cases) {
      state.rpc.resolve_exam_student = raise(message);
      const response = await resolve({ student_id: "0042" });
      expect(response.status).toBe(status);
      expect((await response.json()).error.code).toBe(code);
    }
    state.calls = [];
    expect((await resolve({ student_id: "" })).status).toBe(400);
    expect((await resolve({ student_id: "0042", extra: 1 })).status).toBe(400);
    expect(state.calls).toEqual([]);
  });

  it("hides foreign exams and refuses non-members", async () => {
    state.examAcademy = null;
    expect((await resolve({ student_id: "0042" })).status).toBe(404);
    state.examAcademy = ACADEMY;
    state.role = null;
    expect((await resolve({ student_id: "0042" })).status).toBe(403);
    expect(state.calls).toEqual([]);
  });

  it("reports marking actions and whether codes are issued on the exam read", async () => {
    state.rpc.get_exam = { data: examDoc(), error: null };
    const read = async () => (await examRoute.GET(new Request(base, { headers: { authorization: "Bearer aaa.bbb.ccc" } }), { params: Promise.resolve({ examId: EXAM }) })).json();
    expect(await read()).toMatchObject({ student_codes_enabled: false, actions: { correct: false, mark: true, record_work: true, announce: true } });
    state.codes = true;
    state.rpc.get_exam = { data: examDoc({ phase: "closed" }), error: null };
    expect(await read()).toMatchObject({ student_codes_enabled: true, actions: { mark: true, record_work: false, announce: true } });
    state.rpc.get_exam = { data: examDoc({ archived_at: "2026-12-16T10:00:00Z" }), error: null };
    expect(await read()).toMatchObject({ actions: { correct: false, mark: false, record_work: false, announce: false } });
  });
});

describe("staff exam preparation over bearer tokens", () => {
  it("creates an exam with the client's id from a snake_case draft", async () => {
    state.rpc.create_exam = { data: examDoc(), error: null };
    const response = await academyExams.POST(academyRequest("POST", { exam_id: EXAM, academic_year_id: YEAR, draft }), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: EXAM, version: 1, phase: "ready" });
    expect(args("create_exam")).toMatchObject({ p_academy_id: ACADEMY, p_academic_year_id: YEAR, p_exam_id: EXAM, p_draft: {
      title: "Fractions", audience: "level", level_id: "g9", time_limit_minutes: 30,
      parts: [{ kind: "question_sheet", questions: [{ prompt: "1/2 + 1/4?", max_score: "1", choices: [{ label: "3/4", is_correct: true }, { label: "2/6", is_correct: false }] }] }],
    } });
  });

  it("preserves create conflicts even for readable exams and refuses invalid drafts before any command", async () => {
    state.rpc.create_exam = raise("exam_conflict");
    state.rpc.get_exam = { data: examDoc(), error: null };
    const replay = await academyExams.POST(academyRequest("POST", { exam_id: EXAM, academic_year_id: YEAR, draft }), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(replay.status).toBe(409);
    expect(await replay.json()).toMatchObject({ error: { code: "EXAM_CONFLICT" } });
    expect(state.calls.some((c) => c[0] === "get_exam")).toBe(false);
    state.calls = [];
    const invalid = await academyExams.POST(academyRequest("POST", { exam_id: EXAM, academic_year_id: YEAR, draft: { ...draft, audience: "groups" } }), { params: Promise.resolve({ academyId: ACADEMY }) });
    expect(invalid.status).toBe(400);
    expect(state.calls.some((c) => c[0] === "create_exam")).toBe(false);
  });

  it("saves preparation against the version read and maps locks and conflicts", async () => {
    const patch = (body: unknown) => examRoute.PATCH(new Request(base, { method: "PATCH", body: JSON.stringify(body), headers: { authorization: "Bearer aaa.bbb.ccc", "content-type": "application/json" } }), { params: Promise.resolve({ examId: EXAM }) });
    state.rpc.update_exam = { data: examDoc({ version: 2 }), error: null };
    const ok = await patch({ expected_version: 1, draft });
    expect(ok.status).toBe(200);
    expect(args("update_exam")).toMatchObject({ p_exam_id: EXAM, p_expected_version: 1 });
    state.rpc.update_exam = raise("exam_conflict");
    expect((await patch({ expected_version: 1, draft })).status).toBe(409);
    state.rpc.update_exam = raise("structure_locked");
    const locked = await patch({ expected_version: 2, draft });
    expect(locked.status).toBe(422);
    expect(await locked.json()).toMatchObject({ error: { code: "EXAM_REJECTED" } });
    state.rpc.save_exam_settings = { data: examDoc({ version: 3 }), error: null };
    await patch({ expected_version: 2, draft, availability: { opens_at: "2026-12-20T08:00:00Z", closes_at: "2026-12-20T10:00:00Z" } });
    expect(args("save_exam_settings")).toMatchObject({ p_opens_at: "2026-12-20T08:00:00Z", p_closes_at: "2026-12-20T10:00:00Z" });
  });

  it("sets the window and archives with managers' rules decided by the database", async () => {
    const post = (path: string, body: unknown) => new Request(`${base}${path}`, { method: "POST", body: JSON.stringify(body), headers: { authorization: "Bearer aaa.bbb.ccc", "content-type": "application/json" } });
    state.rpc.configure_exam_availability = raise("forbidden");
    expect((await work.availability.POST(post("/availability", { expected_version: 1, opens_at: "2026-12-20T08:00:00Z", closes_at: "2026-12-20T10:00:00Z" }), { examId: EXAM })).status).toBe(403);
    expect((await work.availability.POST(post("/availability", { expected_version: 1, opens_at: "2026-12-20T08:00:00Z", closes_at: null }), { examId: EXAM })).status).toBe(400);
    state.rpc.archive_exam = { data: examDoc({ archived_at: "2026-12-15T11:00:00Z", phase: "archived" }), error: null };
    const archived = await work.archive.POST(post("/archive", { expected_version: 1 }), { examId: EXAM });
    expect(await archived.json()).toMatchObject({ phase: "archived" });
    state.examAcademy = null;
    expect((await work.archive.POST(post("/archive", { expected_version: 1 }), { examId: EXAM })).status).toBe(404);
  });
});

describe("staff exam scoring corrections over bearer tokens", () => {
  const post = (body: unknown, key: string | null = KEY) => send("POST", "/corrections", body, key);
  const locked = examDoc({ structure_locked_at: "2026-12-15T10:30:00Z", work_started_at: "2026-12-15T10:00:00Z", scoring_revision: 3 });

  it("offers corrections to managers once the structure locks, never to instructors", async () => {
    state.rpc.get_exam = { data: locked, error: null };
    const read = () => examRoute.GET(new Request(base, { headers: { authorization: "Bearer aaa.bbb.ccc" } }), { params: Promise.resolve({ examId: EXAM }) });
    expect(await (await read()).json()).toMatchObject({ actions: { correct: false } });
    state.role = "admin";
    expect(await (await read()).json()).toMatchObject({ actions: { correct: true } });
    state.rpc.get_exam = { data: examDoc(), error: null };
    expect(await (await read()).json()).toMatchObject({ actions: { correct: false } });
  });

  it("corrects a key and excludes a question against the reviewed scoring revision with the Idempotency-Key", async () => {
    state.role = "admin";
    state.rpc.correct_exam_key = { data: { exam: { ...locked, scoring_revision: 4 } }, error: null };
    const corrected = await work.corrections.POST(post({ kind: "key", question_id: QUESTION, choice_id: CHOICE, expected_scoring_revision: 3 }), { examId: EXAM });
    expect(corrected.status).toBe(200);
    expect(await corrected.json()).toMatchObject({ scoring_revision: 4 });
    expect(args("correct_exam_key")).toEqual({
      p_academy_id: ACADEMY, p_exam_id: EXAM, p_question_id: QUESTION, p_choice_id: CHOICE, p_expected_scoring_revision: 3, p_key: KEY,
    });
    state.rpc.exclude_exam_question = { data: { exam: { ...locked, scoring_revision: 5 } }, error: null };
    const excluded = await work.corrections.POST(post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 4 }), { examId: EXAM });
    expect(await excluded.json()).toMatchObject({ scoring_revision: 5 });
    expect(args("exclude_exam_question")).toEqual({ p_academy_id: ACADEMY, p_exam_id: EXAM, p_question_id: QUESTION, p_expected_scoring_revision: 4, p_key: KEY });
  });

  it("refuses requests without a key, a choice for a key correction, or with structure edits before any command", async () => {
    state.role = "admin";
    expect((await work.corrections.POST(post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 1 }, null), { examId: EXAM })).status).toBe(400);
    expect((await work.corrections.POST(post({ kind: "key", question_id: QUESTION, expected_scoring_revision: 1 }), { examId: EXAM })).status).toBe(400);
    expect((await work.corrections.POST(post({ kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 1, max_score: "2" }), { examId: EXAM })).status).toBe(400);
    expect((await work.corrections.POST(post({ kind: "reinstate", question_id: QUESTION, expected_scoring_revision: 1 }), { examId: EXAM })).status).toBe(400);
    expect(state.calls).toEqual([]);
  });

  it("maps a changed basis to a conflict and the last scored question, permissions and closed years to refusals", async () => {
    const exclusion = { kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 3 };
    const cases: [string, number, string][] = [
      ["stale_basis", 409, "EXAM_CONFLICT"], ["invalid_exclusion", 422, "EXAM_REJECTED"], ["forbidden", 403, "FORBIDDEN"],
      ["year_unavailable", 409, "YEAR_CLOSED"], ["question_excluded", 422, "EXAM_REJECTED"], ["idempotency_conflict", 409, "IDEMPOTENCY_CONFLICT"],
    ];
    for (const [message, status, code] of cases) {
      state.rpc.exclude_exam_question = raise(message);
      const response = await work.corrections.POST(post(exclusion), { examId: EXAM });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    state.rpc.exclude_exam_question = raise("invalid_exclusion");
    expect(await (await work.corrections.POST(post(exclusion), { examId: EXAM })).json())
      .toMatchObject({ error: { message: "At least one question must keep counting toward the score." } });
  });

  it("hides foreign exams and refuses non-members and unauthenticated callers", async () => {
    const body = { kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 1 };
    state.examAcademy = null;
    expect((await work.corrections.POST(post(body), { examId: EXAM })).status).toBe(404);
    state.examAcademy = ACADEMY;
    state.role = null;
    expect((await work.corrections.POST(post(body), { examId: EXAM })).status).toBe(403);
    const anonymous = new Request(`${base}/corrections`, { method: "POST", body: JSON.stringify(body), headers: { "idempotency-key": KEY } });
    expect((await work.corrections.POST(anonymous, { examId: EXAM })).status).toBe(401);
    expect(state.calls).toEqual([]);
  });
});
