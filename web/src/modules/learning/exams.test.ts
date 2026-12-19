import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), staff: false as boolean, bucket: vi.fn(), signUrls: vi.fn() }));
vi.mock("@/lib/supabase/authority", () => ({
  cookieAuthority: async () => { throw new Error("cookie authority must not be used by the bearer API"); },
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        if (name === "is_staff_account") return { data: mocks.staff, error: null };
        return mocks.rpc(name, args);
      },
    },
  } : null,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: mocks.bucket } }) }));

const exams = await import("./exams");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ACADEMY = id(1), PAUSED = id(2), EXAM = id(10), ATTEMPT = id(11), KEY = id(30), PART = id(40), QUESTION = id(60), CHOICE = id(61), IMAGE = id(70), EVENT = id(80);
const TOKEN = "a".repeat(64);
const NOW = "2026-12-16T10:00:00Z";
const academies = [
  { id: ACADEMY, name: "Newton", slug: "newton", icon: "atom", access: "active", participationType: "online_only" },
  { id: PAUSED, name: "Atlas", slug: "atlas", icon: "atom", access: "suspended", participationType: "in_person" },
];
const attempt = {
  id: ATTEMPT, started_at: NOW, deadline_at: "2026-12-16T10:45:00Z", cutoff_at: "2026-12-16T10:45:00Z", departure_count: 0,
  finalized_at: null, finalization_reason: null, superseded: false, answers_version: 0,
};
const brief = { server_now: NOW, attempt, excluded_question_ids: [] };
const terminal = { account_id: id(5), server_now: NOW, attempt: { ...attempt, finalized_at: NOW, finalization_reason: "submitted" }, submission: { source: "online", reason: "submitted", submitted_at: NOW } };
const overview = {
  exam_id: EXAM, title: "Unit 3", instructions: "Answer all", server_now: NOW, time_limit_minutes: 45, opens_at: NOW, closes_at: "2026-12-16T12:00:00Z",
  actual_closes_at: "2026-12-16T12:02:00Z", phase: "open", action: "start", attempt: null, submission: null, result: null,
};
const answering = {
  status: "state",
  state: {
    account_id: id(5), server_now: NOW, title: "Unit 3", instructions: "Answer all", attempt,
    editor: { generation: 1, expires_at: NOW, heartbeat_seconds: 30, lease_seconds: 90 },
    parts: [{
      id: PART, title: "Part A", instructions: null, kind: "question_sheet",
      questions: [{ id: QUESTION, number: 1, prompt: "{{image:" + IMAGE + "}}", excluded: false, points: "2.00", max_score: "2.00",
        choices: [{ id: CHOICE, label: "A", is_correct: true }] }],
    }],
    excluded_question_ids: [], answers: [], departures: [],
  },
};

type Answer = { data?: unknown; error?: { message: string; code?: string; details?: string } | null };
function database(answers: Record<string, Answer | ((args: Record<string, unknown>) => Answer)>) {
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    const answer = name === "list_my_student_academies" ? answers[name] ?? { data: academies } : answers[name];
    if (!answer) throw new Error(`unexpected rpc ${name}`);
    const value = typeof answer === "function" ? answer(args) : answer;
    return { data: value.data ?? null, error: value.error ?? null };
  });
}
const refuse = (message: string, details?: string): Answer => ({ error: { code: "P0001", message, ...(details ? { details } : {}) } });
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const root = (academy = ACADEMY, exam = EXAM) => `http://edra.localhost:3000/api/v1/student/academies/${academy}/exams/${exam}`;
const send = (url: string, method: string, json?: unknown, headers: Record<string, string> = auth) => new Request(url, {
  method, headers: { ...headers, ...(json === undefined ? {} : { "content-type": "application/json" }) }, ...(json === undefined ? {} : { body: JSON.stringify(json) }),
});
const body = async (response: Response) => ({ status: response.status, json: await response.json() });
const calls = (name: string) => mocks.rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
const params = (academyId = ACADEMY, examId = EXAM) => ({ academyId, examId });
const command = (json: unknown, academyId = ACADEMY, examId = EXAM) =>
  exams.commands.POST(send(`${root(academyId, examId)}/commands`, "POST", json), params(academyId, examId));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  mocks.bucket.mockReturnValue({ createSignedUrls: mocks.signUrls });
});

describe("authority", () => {
  it("refuses missing tokens, mixed credentials and staff accounts before any exam is read", async () => {
    database({});
    expect((await exams.exam.GET(send(root(), "GET", undefined, {}), params())).status).toBe(401);
    const mixed = await exams.exam.GET(send(root(), "GET", undefined, { ...auth, cookie: "edra-auth-v1=x" }), params());
    expect(await body(mixed)).toMatchObject({ status: 400, json: { error: { code: "AMBIGUOUS_AUTHENTICATION" } } });
    mocks.staff = true;
    expect(await body(await command({ operation: "enter", token: null }))).toMatchObject({ status: 403, json: { error: { code: "STUDENT_ACCOUNT_REQUIRED" } } });
    expect(calls("get_my_exam_overview")).toHaveLength(0);
    expect(calls("enter_my_exam")).toHaveLength(0);
  });

  it("checks the connected academy and the exam id before the database operation", async () => {
    database({});
    expect((await exams.exam.GET(send(root(id(3)), "GET"), params(id(3)))).status).toBe(404);
    expect(await body(await exams.review.GET(send(`${root(PAUSED)}/review`, "GET"), params(PAUSED))))
      .toMatchObject({ status: 403, json: { error: { code: "LEARNING_UNAVAILABLE", details: { reason: "suspended" } } } });
    expect((await command({ operation: "enter", token: null }, ACADEMY, "not-a-uuid")).status).toBe(404);
    expect(calls("get_my_exam_review")).toHaveLength(0);
    expect(calls("enter_my_exam")).toHaveLength(0);
  });

  it("maps database refusals of the student to the shared error codes", async () => {
    database({ get_my_exam_overview: refuse("student_link_unavailable") });
    expect(await body(await exams.exam.GET(send(root(), "GET"), params())))
      .toMatchObject({ status: 403, json: { error: { code: "LEARNING_UNAVAILABLE", details: { reason: "unavailable" } } } });
    database({ get_my_exam_overview: refuse("not_found") });
    expect((await exams.exam.GET(send(root(), "GET"), params())).status).toBe(404);
    database({ get_my_exam_overview: refuse("forbidden") });
    expect((await exams.exam.GET(send(root(), "GET"), params())).status).toBe(401);
    database({ get_my_exam_overview: { error: { message: "boom", code: "XX000" } } });
    expect((await exams.exam.GET(send(root(), "GET"), params())).status).toBe(503);
  });
});

describe("overview", () => {
  it("returns the portal overview directly as the verified bearer", async () => {
    database({ get_my_exam_overview: { data: overview } });
    const response = await body(await exams.exam.GET(send(root(), "GET"), params()));
    expect(response).toEqual({ status: 200, json: {
      examId: EXAM, title: "Unit 3", instructions: "Answer all", timeLimitMinutes: 45, opensAt: NOW, closesAt: "2026-12-16T12:00:00Z",
      actualClosesAt: "2026-12-16T12:02:00Z", serverNow: NOW, phase: "open", action: "start", attempt: null, submission: null, result: null,
    } });
    expect(calls("get_my_exam_overview")).toEqual([{ p_academy_id: ACADEMY, p_exam_id: EXAM }]);
    expect(calls("enter_my_exam")).toHaveLength(0);
  });
});

describe("commands", () => {
  it("enters with a null token and returns the entry without the internal ok flag", async () => {
    database({ enter_my_exam: { data: { attempt, active: true, editor: { status: "claimed", token: TOKEN, generation: 1, expires_at: NOW, heartbeat_seconds: 30, lease_seconds: 90 } } } });
    const response = await body(await command({ operation: "enter", token: null }));
    expect(response.status).toBe(200);
    expect(response.json).not.toHaveProperty("ok");
    expect(response.json).toMatchObject({ active: true, attempt: { id: ATTEMPT, answersVersion: 0 }, editor: { status: "claimed", token: TOKEN, generation: 1, leaseSeconds: 90 } });
    expect(calls("enter_my_exam")).toEqual([{ p_academy_id: ACADEMY, p_exam_id: EXAM, p_token: null }]);
  });

  it("returns active questions with authored points and no keys", async () => {
    database({ get_my_exam_answering: { data: answering } });
    const response = await body(await command({ operation: "read", token: TOKEN }));
    expect(response.status).toBe(200);
    expect(response.json).not.toHaveProperty("ok");
    expect(response.json.kind).toBe("state");
    expect(response.json.state.parts[0].questions[0]).toEqual({
      id: QUESTION, number: 1, prompt: "{{image:" + IMAGE + "}}", points: "2.00", excluded: false, kind: "question_sheet", partId: PART,
      choices: [{ id: CHOICE, label: "A" }],
    });
    expect(JSON.stringify(response.json)).not.toMatch(/is_correct|max_score|isCorrect/);
  });

  it("reports points as null before the database provides them", async () => {
    const legacy = structuredClone(answering);
    delete (legacy.state.parts[0].questions[0] as { points?: string }).points;
    database({ get_my_exam_answering: { data: legacy } });
    expect((await body(await command({ operation: "read", token: TOKEN }))).json.state.parts[0].questions[0].points).toBeNull();
  });

  it("saves a patch with its operation key and generation", async () => {
    database({ save_my_exam_answers: { data: { outcome: "saved", answers_version: 1, replayed: false, state: brief } } });
    const response = await body(await command({
      operation: "save", token: TOKEN, generation: 1, expectedVersion: 0, key: KEY,
      answers: [{ questionId: QUESTION, choiceId: CHOICE }, { questionId: id(62), text: "Because" }],
    }));
    expect(response).toMatchObject({ status: 200, json: { kind: "saved", answersVersion: 1, replayed: false, state: { serverNow: NOW } } });
    expect(calls("save_my_exam_answers")).toEqual([{
      p_academy_id: ACADEMY, p_exam_id: EXAM, p_token: TOKEN, p_generation: 1, p_expected_version: 0, p_key: KEY,
      p_answers: [{ question_id: QUESTION, choice_id: CHOICE }, { question_id: id(62), text_answer: "Because" }],
    }]);
  });

  it("routes each operation to its fenced database command", async () => {
    database({
      claim_my_exam_editor: { data: { status: "busy", retry_after: 20 } },
      renew_my_exam_editor: { data: { status: "lost", reason: "replaced" } },
      release_my_exam_editor: { data: { status: "released" } },
      submit_my_exam: { data: { outcome: "submitted", replayed: false, state: terminal } },
      record_my_exam_departure: { data: { outcome: "warned", departure: { event_id: EVENT, ordinal: 1, question_id: null, outcome: "warned", next_question_id: QUESTION }, state: brief } },
    });
    expect((await body(await command({ operation: "claim", token: TOKEN }))).json).toEqual({ kind: "busy", retryAfter: 20 });
    expect((await body(await command({ operation: "renew", token: TOKEN }))).json).toEqual({ kind: "editor_lost", reason: "replaced" });
    expect((await body(await command({ operation: "release", token: TOKEN }))).json).toEqual({ kind: "released" });
    expect((await body(await command({ operation: "submit", token: TOKEN, generation: 1, expectedVersion: 0, key: KEY }))).json)
      .toMatchObject({ kind: "submitted", replayed: false, state: { submission: { source: "online", reason: "submitted" } } });
    expect((await body(await command({ operation: "departure", token: TOKEN, generation: 1, eventId: EVENT, questionId: null }))).json)
      .toMatchObject({ kind: "warned", departure: { eventId: EVENT, ordinal: 1, nextQuestionId: QUESTION } });
    expect(calls("submit_my_exam")).toEqual([{ p_academy_id: ACADEMY, p_exam_id: EXAM, p_token: TOKEN, p_generation: 1, p_expected_version: 0, p_key: KEY }]);
    expect(calls("record_my_exam_departure")).toEqual([{ p_academy_id: ACADEMY, p_exam_id: EXAM, p_token: TOKEN, p_generation: 1, p_event_id: EVENT, p_question_id: null }]);
  });

  it("rejects path ids, unknown operations, unknown fields and invalid values before the database", async () => {
    database({});
    for (const json of [
      { operation: "enter", token: null, examId: EXAM },
      { operation: "enter", token: null, academyId: ACADEMY },
      { operation: "takeover", token: TOKEN },
      { operation: "renew", token: TOKEN, transfer: true },
      { operation: "save", token: TOKEN, generation: 1, expectedVersion: 0, answers: [{ questionId: QUESTION, choiceId: null }] },
      { operation: "save", token: TOKEN, generation: 1, expectedVersion: 0, key: KEY, answers: [{ questionId: QUESTION, choiceId: null, text: "x" }] },
      { operation: "enter" },
      { operation: "read", token: "short" },
      [],
    ]) {
      expect(await body(await command(json))).toMatchObject({ status: 400, json: { error: { code: "INVALID_REQUEST" } } });
    }
    expect(mocks.rpc.mock.calls.filter(([name]) => name !== "list_my_student_academies")).toHaveLength(0);
  });

  it("answers domain refusals as EXAM_REFUSED with the reason", async () => {
    database({ enter_my_exam: refuse("not_open") });
    expect(await body(await command({ operation: "enter", token: null }))).toMatchObject({
      status: 409, json: { error: { code: "EXAM_REFUSED", message: "This exam isn’t open for new attempts.", details: { reason: "not_open" } } },
    });
    database({ submit_my_exam: refuse("uploads_pending") });
    expect(await body(await command({ operation: "submit", token: TOKEN, generation: 1, expectedVersion: 0, key: KEY })))
      .toMatchObject({ status: 409, json: { error: { code: "EXAM_REFUSED", details: { reason: "uploads_pending" } } } });
    database({ save_my_exam_answers: refuse("idempotency_conflict") });
    const save = { operation: "save", token: TOKEN, generation: 1, expectedVersion: 0, key: KEY, answers: [{ questionId: QUESTION, choiceId: null }] };
    expect(await body(await command(save))).toMatchObject({ status: 409, json: { error: { code: "IDEMPOTENCY_CONFLICT" } } });
    database({ save_my_exam_answers: refuse("throttled", "30") });
    const throttled = await command(save);
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("retry-after")).toBe("30");
  });
});

describe("question images", () => {
  it("signs only database-authorized images with server issue and expiry times", async () => {
    database({ authorize_my_exam_images: { data: { status: "ok", academy_id: ACADEMY, image_ids: [IMAGE] } } });
    mocks.signUrls.mockResolvedValue({ data: [{ signedUrl: "https://signed.example/image", error: null }], error: null });
    const before = Date.now();
    const response = await body(await exams.images.POST(send(`${root()}/images`, "POST", { token: TOKEN, imageIds: [IMAGE, IMAGE] }), params()));
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ kind: "urls", urls: { [IMAGE]: "https://signed.example/image" }, expiresInSeconds: 60 });
    expect(response.json).not.toHaveProperty("ok");
    const issued = Date.parse(response.json.issuedAt);
    expect(issued).toBeGreaterThanOrEqual(before - 1);
    expect(Date.parse(response.json.expiresAt) - issued).toBe(60_000);
    expect(calls("authorize_my_exam_images")).toEqual([{ p_academy_id: ACADEMY, p_exam_id: EXAM, p_token: TOKEN, p_image_ids: [IMAGE] }]);
    expect(mocks.signUrls).toHaveBeenCalledWith([`${ACADEMY}/${IMAGE}`], 60);
  });

  it("passes a lost editor through without URLs and refuses without the storage credential", async () => {
    database({ authorize_my_exam_images: { data: { status: "lost" } } });
    expect((await body(await exams.images.POST(send(`${root()}/images`, "POST", { token: TOKEN, imageIds: [IMAGE] }), params()))).json).toEqual({ kind: "editor_lost" });
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    mocks.rpc.mockClear();
    database({});
    expect(await body(await exams.images.POST(send(`${root()}/images`, "POST", { token: TOKEN, imageIds: [IMAGE] }), params())))
      .toMatchObject({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE", details: { reason: "storage" } } } });
    expect(calls("authorize_my_exam_images")).toHaveLength(0);
    expect((await exams.images.POST(send(`${root()}/images`, "POST", { token: TOKEN, imageIds: [IMAGE], academyId: ACADEMY }), params())).status).toBe(400);
  });
});

describe("review", () => {
  it("returns only a status reason before qualification", async () => {
    database({ get_my_exam_review: { data: { status: "unavailable", account_id: id(5), server_now: NOW, reason: "awaiting_result" } } });
    const response = await body(await exams.review.GET(send(`${root()}/review`, "GET"), params()));
    expect(response).toEqual({ status: 200, json: { status: "unavailable", accountId: id(5), serverNow: NOW, reason: "awaiting_result" } });
    expect(calls("get_my_exam_review")).toEqual([{ p_academy_id: ACADEMY, p_exam_id: EXAM }]);
  });

  it("returns the qualified review without marks or maxima", async () => {
    database({ get_my_exam_review: { data: {
      status: "available", account_id: id(5), server_now: NOW, source: "online", notes: "Notes",
      parts: [{ id: PART, title: "Part A", instructions: null, kind: "question_sheet", questions: [{
        id: QUESTION, number: 1, prompt: "P", excluded: false, choices: [{ id: CHOICE, label: "A" }], answer: { state: "choice", choice_id: CHOICE },
        correct_choice_id: CHOICE, model_answer: "", max_score: "2.00", score: "2.00",
      }] }],
    } } });
    const response = await body(await exams.review.GET(send(`${root()}/review`, "GET"), params()));
    expect(response.json.parts[0].questions[0]).toEqual({
      id: QUESTION, number: 1, prompt: "P", excluded: false, kind: "question_sheet", choices: [{ id: CHOICE, label: "A" }],
      answer: { state: "choice", choiceId: CHOICE }, correctChoiceId: CHOICE, modelAnswer: "",
    });
    expect(JSON.stringify(response.json)).not.toMatch(/max_score|score/);
  });

  it("signs review images only when the review qualifies", async () => {
    database({ authorize_my_exam_review_images: { data: { status: "unavailable" } } });
    const locked = await body(await exams.reviewImages.POST(send(`${root()}/review/images`, "POST", { imageIds: [IMAGE] }), params()));
    expect(locked).toEqual({ status: 200, json: { kind: "unavailable" } });
    expect(mocks.signUrls).not.toHaveBeenCalled();
    database({ authorize_my_exam_review_images: { data: { status: "ok", academy_id: ACADEMY, image_ids: [IMAGE] } } });
    mocks.signUrls.mockResolvedValue({ data: [{ signedUrl: "https://signed.example/review", error: null }], error: null });
    const open = await body(await exams.reviewImages.POST(send(`${root()}/review/images`, "POST", { imageIds: [IMAGE] }), params()));
    expect(open.json).toMatchObject({ kind: "urls", urls: { [IMAGE]: "https://signed.example/review" }, expiresInSeconds: 60 });
    expect(calls("authorize_my_exam_review_images")).toEqual([
      { p_academy_id: ACADEMY, p_exam_id: EXAM, p_image_ids: [IMAGE] }, { p_academy_id: ACADEMY, p_exam_id: EXAM, p_image_ids: [IMAGE] },
    ]);
    expect((await exams.reviewImages.POST(send(`${root()}/review/images`, "POST", { imageIds: [IMAGE], token: TOKEN }), params())).status).toBe(400);
  });
});
