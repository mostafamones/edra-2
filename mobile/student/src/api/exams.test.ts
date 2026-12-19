import assert from "node:assert/strict";
import { test } from "node:test";

import { ApiClient, ApiError } from "./client.ts";
import { ApiExamsService, decodeCommand, decodeImages, decodeOverview, decodeReview, examFailure, isRetryable } from "./exams.ts";
import { AccountScope } from "../core/scope.ts";
import { ACADEMY, ACCOUNT, answering, attempt, C, EXAM, NOW, overview, Q, refused, TOKEN, uuid } from "../features/exams/testSupport.ts";

test("409 EXAM_REFUSED maps details.reason to the web code with the server's student-facing message", () => {
  const failure = examFailure(refused("not_open", "Closed for new attempts."));
  assert.deepEqual(failure, { code: "not_open", message: "Closed for new attempts.", retryAfter: null, outcomeUnknown: false });
  assert.equal(examFailure(refused("uploads_pending")).code, "uploads_pending");
  // An unknown reason is still a definitive refusal with the server's message (web contract).
  assert.deepEqual([examFailure(refused("something_new", "No.")).code, examFailure(refused("something_new", "No.")).message], ["refused", "No."]);
});

test("transport failures, throttling, authority and cancellation map to stable codes", () => {
  const rejected = (status: number, code: string, details: unknown = null, retryAfter: number | null = null) =>
    new ApiError(status === 403 ? "forbidden" : "rejected", { failure: { status, code, message: "x", requestId: null, retryAfter, details } });
  assert.deepEqual(examFailure(new ApiError("network", { outcomeUnknown: true })), { code: "unavailable", message: examFailure(null).message, retryAfter: null, outcomeUnknown: true });
  assert.equal(examFailure(new ApiError("unreadable", { outcomeUnknown: true })).outcomeUnknown, true);
  assert.equal(examFailure(new ApiError("unauthenticated")).code, "forbidden");
  assert.equal(examFailure(new ApiError("cancelled")).code, "cancelled");
  assert.deepEqual([examFailure(rejected(429, "THROTTLED", null, 7)).code, examFailure(rejected(429, "THROTTLED", null, 7)).retryAfter], ["throttled", 7]);
  assert.equal(examFailure(rejected(404, "NOT_FOUND")).code, "not_found");
  assert.equal(examFailure(rejected(400, "INVALID_REQUEST")).code, "validation");
  assert.equal(examFailure(rejected(403, "LEARNING_UNAVAILABLE", { reason: "suspended" })).code, "student_link_unavailable");
  assert.equal(examFailure(rejected(403, "LEARNING_UNAVAILABLE", { reason: "no_current_year" })).code, "year_unavailable");
  assert.equal(examFailure(rejected(409, "IDEMPOTENCY_CONFLICT")).code, "idempotency_conflict");
  assert.equal(examFailure(rejected(503, "SERVICE_UNAVAILABLE")).outcomeUnknown, true);
  assert.equal(isRetryable(examFailure(rejected(503, "SERVICE_UNAVAILABLE"))), true);
  assert.equal(isRetryable(examFailure(refused("not_eligible"))), false);
});

test("overview decoding validates the exam identity, decimals and vocabularies", () => {
  const value = overview({ action: "submitted", attempt: attempt(), submission: { source: "online", reason: "kicked", submittedAt: NOW, processedAt: NOW },
    result: { total: "17.5", maxScore: "20", publishedAt: NOW, corrected: true, correctedAt: NOW } });
  const decoded = decodeOverview(JSON.parse(JSON.stringify(value)), EXAM);
  assert.equal(decoded.result?.total, "17.5");
  assert.equal(decoded.submission?.reason, "kicked");
  assert.throws(() => decodeOverview(value, uuid(99)));
  assert.throws(() => decodeOverview({ ...value, action: "takeover" }, EXAM));
  assert.throws(() => decodeOverview({ ...value, result: { ...value.result, total: "lots" } }, EXAM));
});

test("command decoding: answering rejects foreign choices and answers for unknown questions", () => {
  const doc = answering({ answers: { [Q[0]!]: { choiceId: C[0]!, text: null } } });
  const read = decodeCommand("read", { kind: "state", state: doc });
  assert.equal(read.kind, "state");
  assert.throws(() => decodeCommand("read", { kind: "state", state: { ...doc, answers: { [Q[0]!]: { choiceId: C[2]!, text: null } } } }));
  assert.throws(() => decodeCommand("read", { kind: "state", state: { ...doc, answers: { [uuid(999)]: { choiceId: null, text: "x" } } } }));
  assert.deepEqual(decodeCommand("save", { kind: "editor_lost", reason: "replaced", acknowledgedVersion: 3 }), { kind: "editor_lost", reason: "replaced", acknowledgedVersion: 3 });
  assert.equal(decodeCommand("claim", { kind: "busy", retryAfter: 30 }).kind, "busy");
  assert.throws(() => decodeCommand("claim", { kind: "claimed", token: "short", generation: 1, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 }));
  const entry = decodeCommand("enter", { attempt: attempt(), active: true, editor: { status: "busy", retryAfter: 12 } });
  assert.deepEqual(entry.editor, { status: "busy", retryAfter: 12 });
  const departure = decodeCommand("departure", { kind: "kicked", departure: { eventId: uuid(5), ordinal: 3, questionId: Q[0], outcome: "kicked", nextQuestionId: null },
    state: { accountId: ACCOUNT, serverNow: NOW, attempt: attempt({ finalizedAt: NOW, finalizationReason: "kicked", departureCount: 3 }), submission: null } });
  assert.equal(departure.kind, "kicked");
});

test("review decoding keeps the gate's reason and validates selected and correct choices", () => {
  assert.deepEqual(decodeReview({ status: "unavailable", accountId: ACCOUNT, serverNow: NOW, reason: "awaiting_closure" }).status, "unavailable");
  const question = { id: Q[0], number: 1, prompt: "p", excluded: false, kind: "question_sheet", choices: [{ id: C[0], label: "A" }], answer: { state: "choice", choiceId: C[0] }, correctChoiceId: C[0], modelAnswer: "" };
  const available = { status: "available", accountId: ACCOUNT, serverNow: NOW, source: "online", notes: "", parts: [{ id: uuid(301), title: "P", instructions: "", kind: "question_sheet", questions: [question] }] };
  assert.equal(decodeReview(available).status, "available");
  assert.throws(() => decodeReview({ ...available, parts: [{ ...available.parts[0], questions: [{ ...question, correctChoiceId: C[1] }] }] }));
});

test("image decoding keeps only requested HTTPS urls and times expiry on this device", () => {
  const out = decodeImages({ kind: "urls", urls: { [uuid(7)]: "https://x.example/a", [uuid(8)]: "https://x.example/b" }, expiresInSeconds: 60 }, [uuid(7)], 1_000, false);
  assert.deepEqual(out, { kind: "urls", urls: { [uuid(7)]: "https://x.example/a" }, expiresAt: new Date(61_000).toISOString() });
  assert.throws(() => decodeImages({ kind: "urls", urls: { [uuid(7)]: "http://x.example/a" }, expiresInSeconds: 60 }, [uuid(7)], 0, false));
  assert.deepEqual(decodeImages({ kind: "unavailable" }, [], 0, true), { kind: "unavailable" });
  assert.throws(() => decodeImages({ kind: "editor_lost" }, [], 0, true));
});

test("the service posts commands to the exam path with the key as Idempotency-Key and unwraps the student type", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const api = new ApiClient({
    origin: "https://edra.example",
    auth: { accessToken: async () => "jwt" },
    newId: () => uuid(77),
    fetch: async (url, init) => {
      calls.push({ url, init });
      const body = url.endsWith("/commands")
        ? { kind: "saved", answersVersion: 2, replayed: false, state: { serverNow: NOW, attempt: attempt({ answersVersion: 2 }), excludedQuestionIds: [] } }
        : overview();
      return new Response(JSON.stringify(body), { status: 200 });
    },
  });
  const service = new ApiExamsService(api);
  const call = { scope: new AccountScope(ACCOUNT), academyId: ACADEMY, examId: EXAM };
  const key = uuid(55);
  const saved = await service.command(call, { operation: "save", token: TOKEN, generation: 1, expectedVersion: 1, key, answers: [{ questionId: Q[0]!, choiceId: C[0]! }] });
  assert.equal(saved.kind, "saved");
  assert.equal(calls[0]!.url, `https://edra.example/api/v1/student/academies/${ACADEMY}/exams/${EXAM}/commands`);
  assert.equal((calls[0]!.init.headers as Record<string, string>)["Idempotency-Key"], key);
  assert.deepEqual(JSON.parse(calls[0]!.init.body as string), { operation: "save", token: TOKEN, generation: 1, expectedVersion: 1, key, answers: [{ questionId: Q[0], choiceId: C[0] }] });
  await service.overview(call);
  assert.equal(calls[1]!.url, `https://edra.example/api/v1/student/academies/${ACADEMY}/exams/${EXAM}`);
  assert.equal(calls[1]!.init.method, "GET");
  await assert.rejects(service.overview({ ...call, examId: "../work" }));
});
