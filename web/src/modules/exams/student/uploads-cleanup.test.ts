import { beforeEach, describe, expect, it, vi } from "vitest";

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const EXAM = "22222222-2222-4222-8222-222222222222";
const TOKEN = "a".repeat(64);
const KEY = "55555555-5555-4555-8555-555555555555";

const state = vi.hoisted(() => ({ response: null as unknown, cleanup: vi.fn(async () => undefined) }));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  cookieAuthority: async () => ({ userId: "student-1", db: { rpc: async () => ({ data: state.response, error: null }) } }),
}));
vi.mock("../uploads/data", () => ({ cleanupExamUploads: state.cleanup }));
// The mappers are covered elsewhere; here the database outcome passes through so only the wiring is tested.
vi.mock("./mapper", async (original) => {
  const actual = await original<typeof import("./mapper")>();
  const pass = (value: unknown) => value;
  return { ...actual, toStudentExamSubmit: pass, toStudentExamDeparture: pass, toStudentExamSave: pass, toStudentExamRead: pass,
    toStudentExamHeartbeat: pass, toStudentExamOverview: pass };
});

const { getMyExamOverview, recordMyExamDeparture, renewMyExamEditor, saveMyExamAnswers, submitMyExam } = await import("./data");
const editor = { academyId: ACADEMY, examId: EXAM, token: TOKEN };

beforeEach(() => { state.cleanup.mockClear(); });

describe("upload cleanup on exam finalization", () => {
  it("runs after explicit submission, a kick and any finalized outcome", async () => {
    for (const kind of ["submitted", "finalized", "source_conflict"]) {
      state.response = { kind };
      await submitMyExam({ ...editor, generation: 1, expectedVersion: 0, key: KEY });
    }
    state.response = { kind: "kicked" };
    await recordMyExamDeparture({ ...editor, generation: 1, eventId: KEY, questionId: null });
    state.response = { kind: "finalized" };
    await saveMyExamAnswers({ ...editor, generation: 1, expectedVersion: 0, key: KEY, answers: [{ questionId: KEY, text: "x" }] });
    await renewMyExamEditor(editor);
    expect(state.cleanup).toHaveBeenCalledTimes(6);
    expect(state.cleanup).toHaveBeenCalledWith(ACADEMY, EXAM, undefined);
  });

  it("never runs for active outcomes, refusals or a pre-submission overview", async () => {
    state.response = { kind: "conflict" };
    await submitMyExam({ ...editor, generation: 1, expectedVersion: 0, key: KEY });
    state.response = { kind: "warned" };
    await recordMyExamDeparture({ ...editor, generation: 1, eventId: KEY, questionId: null });
    state.response = { kind: "renewed" };
    await renewMyExamEditor(editor);
    expect(await submitMyExam({ ...editor, generation: 0, expectedVersion: 0, key: KEY })).toMatchObject({ ok: false });
    state.response = { attempt: { id: KEY }, submission: null };
    await getMyExamOverview({ academyId: ACADEMY, examId: EXAM });
    expect(state.cleanup).not.toHaveBeenCalled();
  });

  it("runs after a read settled the attempt, and a cleanup failure never changes the outcome", async () => {
    state.cleanup.mockRejectedValueOnce(new Error("storage down"));
    state.response = { attempt: { id: KEY }, submission: { source: "online" } };
    expect(await getMyExamOverview({ academyId: ACADEMY, examId: EXAM })).toMatchObject({ ok: true });
    state.response = { kind: "submitted" };
    expect(await submitMyExam({ ...editor, generation: 1, expectedVersion: 0, key: KEY })).toMatchObject({ ok: true, kind: "submitted" });
    expect(state.cleanup).toHaveBeenCalledTimes(2);
  });
});
