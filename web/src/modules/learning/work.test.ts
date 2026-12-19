import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), adminRpc: vi.fn(), staff: false as boolean, bucket: vi.fn(),
  upload: vi.fn(), download: vi.fn(), remove: vi.fn(), signUrls: vi.fn(),
}));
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
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ storage: { from: mocks.bucket }, rpc: mocks.adminRpc }),
}));

const work = await import("./work");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ACADEMY = id(1), PAUSED = id(2), ASSIGNMENT = id(10), TOKEN = id(20), KEY = id(30), PART = id(40), FILE = id(50), QUESTION = id(60), IMAGE = id(70);
const academies = [
  { id: ACADEMY, name: "Newton", slug: "newton", icon: "atom", access: "active", participationType: "online_only" },
  { id: PAUSED, name: "Atlas", slug: "atlas", icon: "atom", access: "suspended", participationType: "in_person" },
];
const summary = {
  id: ASSIGNMENT, title: "Forces", dueAt: null, lesson: null, blockedReason: null, canEdit: true, required: true, started: false, receipt: null, result: null,
};
const detail = { ...summary, instructions: "Show working", answerVideos: [] };
const doc = (files: unknown[] = []) => ({
  recordId: id(90), generation: 2, version: 3, answers: { [QUESTION]: null }, leaseUntil: "2026-12-16T10:01:30Z", scoringRevision: 1,
  parts: [{ id: PART, title: "Part 1", instructions: "", responseMode: "upload", kind: "file_upload", questions: [] }], files,
});
const PRIVATE_PATH = `${ACADEMY}/${ASSIGNMENT}/${id(90)}/${FILE}`;

type Answer = { data?: unknown; error?: { message: string; code?: string } | null };
function database(answers: Record<string, Answer | ((args: Record<string, unknown>) => Answer)>) {
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    const answer = name === "list_my_student_academies" ? answers[name] ?? { data: academies } : answers[name];
    if (!answer) throw new Error(`unexpected rpc ${name}`);
    const value = typeof answer === "function" ? answer(args) : answer;
    return { data: value.data ?? null, error: value.error ?? null };
  });
}
const refuse = (message: string): Answer => ({ error: { code: "P0001", message } });
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const root = (academy = ACADEMY) => `http://edra.localhost:3000/api/v1/student/academies/${academy}`;
const send = (url: string, method: string, json?: unknown, headers: Record<string, string> = auth) => new Request(url, {
  method, headers: { ...headers, ...(json === undefined ? {} : { "content-type": "application/json" }) }, ...(json === undefined ? {} : { body: JSON.stringify(json) }),
});
const body = async (response: Response) => ({ status: response.status, json: await response.json() });
const calls = (name: string) => mocks.rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
const params = (academyId = ACADEMY, assignmentId = ASSIGNMENT) => ({ academyId, assignmentId });
const command = (json: unknown, academyId = ACADEMY, assignmentId = ASSIGNMENT) =>
  work.commands.POST(send(`${root(academyId)}/assignments/${assignmentId}/commands`, "POST", json), params(academyId, assignmentId));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  mocks.bucket.mockReturnValue({ createSignedUploadUrl: mocks.upload, download: mocks.download, remove: mocks.remove, createSignedUrls: mocks.signUrls });
  mocks.remove.mockResolvedValue({ error: null });
});

describe("authority", () => {
  it("refuses missing tokens, mixed credentials and staff accounts before any work is read", async () => {
    database({});
    const url = `${root()}/work`;
    expect((await work.work.GET(send(url, "GET", undefined, {}), params())).status).toBe(401);
    const mixed = await work.work.GET(send(url, "GET", undefined, { ...auth, cookie: "edra-auth-v1=x" }), params());
    expect(await body(mixed)).toMatchObject({ status: 400, json: { error: { code: "AMBIGUOUS_AUTHENTICATION" } } });
    mocks.staff = true;
    expect(await body(await work.work.GET(send(url, "GET"), params()))).toMatchObject({ status: 403, json: { error: { code: "STUDENT_ACCOUNT_REQUIRED" } } });
    expect(calls("list_my_assignments")).toEqual([]);
  });

  it("answers 404 for an unconnected academy or malformed ids and 403 for a suspended academy", async () => {
    database({});
    expect((await work.work.GET(send(`${root(id(99))}/work`, "GET"), params(id(99)))).status).toBe(404);
    expect((await work.assignment.GET(send(`${root()}/assignments/nope`, "GET"), params(ACADEMY, "nope"))).status).toBe(404);
    const paused = await body(await command({ operation: "read", token: TOKEN }, PAUSED));
    expect(paused).toMatchObject({ status: 403, json: { error: { code: "LEARNING_UNAVAILABLE", details: { reason: "suspended" } } } });
    expect(calls("assignment_student_command")).toEqual([]);
  });
});

describe("GET …/work", () => {
  it("returns both lists in camelCase with a combined hasMore", async () => {
    database({
      list_my_assignments: { data: { items: [summary], hasMore: false } },
      list_my_exams: { data: { total: 21, server_now: "2026-12-16T10:00:00Z", items: [{
        exam_id: id(80), title: "Midterm", time_limit_minutes: 60, opens_at: null, closes_at: null, actual_closes_at: null, phase: "open", action: "start",
      }] } },
    });
    const { status, json } = await body(await work.work.GET(send(`${root()}/work?page=1`, "GET"), params()));
    expect(status).toBe(200);
    expect(json.assignments).toEqual([summary]);
    expect(json.exams).toEqual([{ examId: id(80), title: "Midterm", timeLimitMinutes: 60, opensAt: null, closesAt: null, actualClosesAt: null, phase: "open", action: "start" }]);
    expect(json.hasMore).toBe(true);
    expect(calls("list_my_assignments")).toEqual([{ p_academy_id: ACADEMY, p_offset: 0, p_search: "" }]);
    expect(calls("list_my_exams")).toEqual([{ p_academy_id: ACADEMY, p_limit: 20, p_offset: 0 }]);
  });

  it("rejects an invalid page and maps a refused student", async () => {
    database({ list_my_assignments: refuse("student_unavailable"), list_my_exams: { data: { total: 0, server_now: "2026-12-16T10:00:00Z", items: [] } } });
    expect((await work.work.GET(send(`${root()}/work?page=0`, "GET"), params())).status).toBe(400);
    const refused = await body(await work.work.GET(send(`${root()}/work`, "GET"), params()));
    expect(refused).toMatchObject({ status: 403, json: { error: { code: "LEARNING_UNAVAILABLE", details: { reason: "unavailable" } } } });
  });
});

describe("GET …/assignments/{assignmentId}", () => {
  it("returns the student assignment without claiming the editor", async () => {
    database({ get_my_assignment: { data: detail } });
    const { status, json } = await body(await work.assignment.GET(send(`${root()}/assignments/${ASSIGNMENT}`, "GET"), params()));
    expect(status).toBe(200);
    expect(json).toEqual(detail);
    expect(calls("assignment_student_command")).toEqual([]);
  });

  it("answers 404 for an assignment the database hides", async () => {
    database({ get_my_assignment: refuse("not_found") });
    expect((await work.assignment.GET(send(`${root()}/assignments/${ASSIGNMENT}`, "GET"), params())).status).toBe(404);
  });
});

describe("POST …/commands", () => {
  it("claims with path ids and strips storage paths from the document", async () => {
    database({ assignment_student_command: { data: doc([{ id: FILE, partId: PART, name: "a.pdf", size: 9, mime: "application/pdf", state: "complete", path: PRIVATE_PATH }]) } });
    const { status, json } = await body(await command({ operation: "claim", token: TOKEN, transfer: true }));
    expect(status).toBe(200);
    expect(json.files).toEqual([{ id: FILE, partId: PART, name: "a.pdf", size: 9, mime: "application/pdf", state: "complete" }]);
    expect(JSON.stringify(json)).not.toContain(PRIVATE_PATH);
    expect(calls("assignment_student_command")).toEqual([{ p_input: { operation: "claim", token: TOKEN, transfer: true, academyId: ACADEMY, assignmentId: ASSIGNMENT } }]);
  });

  it("returns busy for a live editor elsewhere", async () => {
    database({ assignment_student_command: { data: { busy: true } } });
    expect(await body(await command({ operation: "claim", token: TOKEN }))).toEqual({ status: 200, json: { busy: true } });
  });

  it("rejects path ids, unknown fields and malformed commands in the body", async () => {
    database({});
    for (const json of [
      { operation: "read", token: TOKEN, academyId: id(99) },
      { operation: "read", token: TOKEN, assignmentId: id(99) },
      { operation: "read", token: TOKEN, extra: 1 },
      { operation: "save", token: TOKEN, generation: 1, key: KEY, version: 0, answers: {} },
      [],
    ]) expect(await body(await command(json))).toMatchObject({ status: 400, json: { error: { code: "INVALID_REQUEST" } } });
    expect(calls("assignment_student_command")).toEqual([]);
  });

  it("maps domain refusals to ASSIGNMENT_REFUSED with the reason and student message", async () => {
    database({ assignment_student_command: refuse("editor_stale") });
    const { status, json } = await body(await command({ operation: "save", token: TOKEN, generation: 2, key: KEY, version: 3, answers: { [QUESTION]: "x" } }));
    expect(status).toBe(409);
    expect(json.error).toMatchObject({ code: "ASSIGNMENT_REFUSED", details: { reason: "editor_stale" }, message: "This assignment is open on another device or tab." });
  });

  it("maps idempotency conflicts and unexpected database errors", async () => {
    database({ assignment_student_command: refuse("idempotency_conflict") });
    const save = { operation: "save", token: TOKEN, generation: 2, key: KEY, version: 3, answers: { [QUESTION]: "x" } };
    expect(await body(await command(save))).toMatchObject({ status: 409, json: { error: { code: "IDEMPOTENCY_CONFLICT" } } });
    database({ assignment_student_command: { error: { code: "XX000", message: "boom" } } });
    expect((await command(save)).status).toBe(503);
  });

  it("submits, returns the receipt and cleans up removed drafts", async () => {
    const submitted = { ...detail, canEdit: false, blockedReason: "submitted", receipt: { submittedAt: "2026-12-16T10:00:00Z", late: false } };
    database({ assignment_student_command: { data: submitted }, assignment_file_cleanup: { data: [] } });
    const { status, json } = await body(await command({ operation: "submit", token: TOKEN, generation: 2, key: KEY, version: 3, scoringRevision: 1 }));
    expect(status).toBe(200);
    expect(json.receipt).toEqual(submitted.receipt);
    expect(calls("assignment_file_cleanup")).toEqual([{ p_academy_id: ACADEMY, p_assignment_id: ASSIGNMENT, p_completed: [] }]);
  });

  it("switches a Written Work mode and returns the document", async () => {
    database({ assignment_student_command: { data: doc() }, assignment_file_cleanup: { data: [] } });
    const mode = { operation: "mode", token: TOKEN, generation: 2, key: KEY, version: 3, partId: PART, mode: "text", discard: true };
    const { status, json } = await body(await command(mode));
    expect(status).toBe(200);
    expect(json.generation).toBe(2);
    expect(calls("assignment_student_command")).toEqual([{ p_input: { ...mode, academyId: ACADEMY, assignmentId: ASSIGNMENT } }]);
    expect(calls("assignment_file_cleanup")).toHaveLength(1);
    expect((await command({ ...mode, mode: "video" })).status).toBe(400);
  });

  it("registers an upload and returns only the file id and signed URL", async () => {
    database({ assignment_student_command: { data: { fileId: FILE, path: PRIVATE_PATH } } });
    mocks.upload.mockResolvedValue({ data: { signedUrl: "https://storage.invalid/upload?token=once" }, error: null });
    const register = { operation: "register", token: TOKEN, generation: 2, key: KEY, partId: PART, name: "scan.pdf", mime: "application/pdf", size: 9 };
    const { status, json } = await body(await command(register));
    expect(status).toBe(200);
    expect(json).toEqual({ fileId: FILE, url: "https://storage.invalid/upload?token=once" });
    expect(mocks.upload).toHaveBeenCalledWith(PRIVATE_PATH);
    expect((await command({ ...register, mime: "image/gif" })).status).toBe(400);
  });

  it("answers 503 storage without a storage credential for uploads", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    database({});
    const register = { operation: "register", token: TOKEN, generation: 2, key: KEY, partId: PART, name: "scan.pdf", mime: "application/pdf", size: 9 };
    expect(await body(await command(register))).toMatchObject({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE", details: { reason: "storage" } } } });
    expect(calls("assignment_student_command")).toEqual([]);
  });

  it("accepts verified bytes on finish and refuses mismatched content", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF");
    const pending = { id: FILE, partId: PART, name: "scan.pdf", size: pdf.length, mime: "application/pdf", state: "pending", path: PRIVATE_PATH };
    const complete = { ...pending, state: "complete" };
    let reads = 0;
    database({
      assignment_student_command: (args) => {
        const input = args.p_input as { operation: string };
        if (input.operation === "read") return { data: doc([reads++ === 0 ? pending : complete]) };
        return { data: { fileId: FILE, state: "complete" } };
      },
    });
    mocks.download.mockResolvedValue({ data: new Blob([pdf]), error: null });
    mocks.adminRpc.mockResolvedValue({ data: null, error: null });
    const finish = { operation: "finish", token: TOKEN, generation: 2, key: KEY, fileId: FILE };
    const { status, json } = await body(await command(finish));
    expect(status).toBe(200);
    const replay = await body(await command(finish));
    expect(replay.status).toBe(200);
    expect(replay.json).toEqual(json);
    expect(json.files).toEqual([{ id: FILE, partId: PART, name: "scan.pdf", size: pdf.length, mime: "application/pdf", state: "complete" }]);
    expect(mocks.adminRpc).toHaveBeenCalledWith("attest_assignment_upload", expect.objectContaining({ p_file_id: FILE, p_mime: "application/pdf" }));

    reads = 0;
    mocks.download.mockResolvedValue({ data: new Blob([new TextEncoder().encode("not a pdf!!!!!!")]), error: null });
    database({
      assignment_student_command: (args) => ((args.p_input as { operation: string }).operation === "read" ? { data: doc([pending]) } : { data: { fileId: FILE, state: "removed" } }),
      assignment_file_cleanup: { data: [] },
    });
    const refused = await body(await command(finish));
    expect(refused).toMatchObject({ status: 409, json: { error: { code: "ASSIGNMENT_REFUSED", details: { reason: "unsupported_file" } } } });
  });
});

describe("POST …/images", () => {
  const images = (json: unknown) => work.images.POST(send(`${root()}/assignments/${ASSIGNMENT}/images`, "POST", json), params());

  it("signs only images the database authorizes for the current editor", async () => {
    database({ authorize_my_assignment_images: { data: [IMAGE] } });
    mocks.signUrls.mockResolvedValue({ data: [{ signedUrl: "https://storage.invalid/image?token=short", error: null }], error: null });
    const { status, json } = await body(await images({ token: TOKEN, imageIds: [IMAGE, id(71)] }));
    expect(status).toBe(200);
    expect(json.urls).toEqual({ [IMAGE]: "https://storage.invalid/image?token=short" });
    expect(Date.parse(json.expiresAt) - Date.parse(json.issuedAt)).toBe(60_000);
    expect(calls("authorize_my_assignment_images")).toEqual([{ p_input: { academyId: ACADEMY, assignmentId: ASSIGNMENT, token: TOKEN }, p_ids: [IMAGE, id(71)] }]);
  });

  it("rejects malformed bodies and maps a stale editor", async () => {
    database({ authorize_my_assignment_images: refuse("editor_stale") });
    expect((await images({ token: TOKEN, imageIds: [] })).status).toBe(400);
    expect((await images({ token: TOKEN, imageIds: [IMAGE], academyId: ACADEMY })).status).toBe(400);
    expect(await body(await images({ token: TOKEN, imageIds: [IMAGE] }))).toMatchObject({ status: 409, json: { error: { details: { reason: "editor_stale" } } } });
  });
});
