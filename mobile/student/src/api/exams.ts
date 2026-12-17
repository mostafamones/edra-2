import { ApiError, apiPath, type ApiClient, type IdempotencyKey } from "./client.ts";
import { read, UUID } from "./publicClient.ts";
import type { AccountScope } from "../core/scope.ts";

/**
 * Student exam transport (docs/exams.md, web docs/api/student-exams.md). Bodies and responses are camelCase and
 * mirror the web student exam types (`web/src/modules/exams/student/types.ts`) without the `ok` wrapper: a 2xx
 * body is the success value, every refusal is an error envelope. Mobile never imports web code, so the shapes
 * are restated here and every response is validated before it reaches a model.
 *
 * Paths: `/api/v1/student/academies/{academyId}/exams/{examId}` (overview), `/review`, `/commands`, `/images`
 * and `/review/images`. The academy id only locates the exam; the server derives the student from the bearer
 * session and rechecks academy, year, suspension, audience, window and editor ownership on every call.
 */

// ---------------------------------------------------------------------------------------------
// Shared vocabularies (web `modules/exams/types.ts`).

export const EXAM_ACTIONS = ["start", "resume", "submitted", "not_yet_open", "no_new_starts", "ineligible", "unavailable"] as const;
export const EXAM_PHASES = ["preparing", "ready", "scheduled", "open", "headroom", "closed", "archived"] as const;
export const EXAM_PART_KINDS = ["question_sheet", "written_work"] as const;
export const FINALIZATION_REASONS = ["submitted", "timer", "kicked", "window_closed", "physical"] as const;
export const EXAM_SOURCES = ["online", "physical"] as const;

export type ExamAction = (typeof EXAM_ACTIONS)[number];
export type ExamPhase = (typeof EXAM_PHASES)[number];
export type ExamPartKind = (typeof EXAM_PART_KINDS)[number];
export type FinalizationReason = (typeof FINALIZATION_REASONS)[number];
export type ExamSource = (typeof EXAM_SOURCES)[number];

// ---------------------------------------------------------------------------------------------
// Overview and review (no editor token).

export type ExamAttempt = Readonly<{
  startedAt: string;
  deadlineAt: string;
  /** The earlier of the individual deadline and actual closure: the only end time the student sees. */
  cutoffAt: string;
  departureCount: number;
  finalizedAt: string | null;
  finalizationReason: Exclude<FinalizationReason, "physical"> | null;
  superseded: boolean;
}>;

export type ExamSubmission = Readonly<{ source: ExamSource; reason: FinalizationReason; submittedAt: string; processedAt: string }>;

/** The current official total only; never a per-part or per-question breakdown. */
export type ExamResult = Readonly<{ total: string; maxScore: string; publishedAt: string; corrected: boolean; correctedAt: string | null }>;

export type ExamOverview = Readonly<{
  examId: string;
  title: string;
  instructions: string;
  timeLimitMinutes: number | null;
  opensAt: string | null;
  /** Scheduled close: no new starts from here. */
  closesAt: string | null;
  /** Actual close (scheduled close plus the completion period). */
  actualClosesAt: string | null;
  serverNow: string;
  phase: ExamPhase;
  action: ExamAction;
  attempt: ExamAttempt | null;
  submission: ExamSubmission | null;
  result: ExamResult | null;
}>;

export type ExamChoice = Readonly<{ id: string; label: string }>;

export type ExamReviewAnswer =
  | Readonly<{ state: "choice"; choiceId: string }>
  | Readonly<{ state: "text"; text: string }>
  | Readonly<{ state: "blank" }>
  | Readonly<{ state: "paper_work" }>;

export type ExamReviewQuestion = Readonly<{
  id: string;
  number: number;
  prompt: string;
  excluded: boolean;
  kind: ExamPartKind;
  choices: readonly ExamChoice[];
  answer: ExamReviewAnswer;
  correctChoiceId: string | null;
  modelAnswer: string;
}>;

export type ExamReviewPart = Readonly<{ id: string; title: string; instructions: string; kind: ExamPartKind; questions: readonly ExamReviewQuestion[] }>;

export type ExamReviewUnavailableReason = "not_submitted" | "awaiting_closure" | "awaiting_result";

export type ExamReview =
  | Readonly<{ status: "unavailable"; accountId: string; serverNow: string; reason: ExamReviewUnavailableReason }>
  | Readonly<{ status: "available"; accountId: string; serverNow: string; source: ExamSource; notes: string; parts: readonly ExamReviewPart[] }>;

// ---------------------------------------------------------------------------------------------
// Answering (editor token required).

export type ExamAttemptState = ExamAttempt & Readonly<{ id: string; answersVersion: number }>;

export type ExamEditor = Readonly<{ token: string; generation: number; expiresAt: string; heartbeatSeconds: number; leaseSeconds: number }>;

export type ExamEntryEditor = (Readonly<{ status: "claimed" }> & ExamEditor) | Readonly<{ status: "busy"; retryAfter: number }>;

/** Start/resume plus the editor claim from one trusted transaction. A busy claim carries no material. */
export type ExamEntry = Readonly<{ attempt: ExamAttemptState; active: boolean; editor: ExamEntryEditor | null }>;

/** A stored answer: a choice for Question Sheet questions, text for Written Work. */
export type ExamAnswer = Readonly<{ choiceId: string | null; text: string | null }>;

export type ExamQuestion = Readonly<{
  id: string;
  /** Original exam-wide number; exclusions never renumber. */
  number: number;
  prompt: string;
  /** Authored maximum as a decimal string, or null (always null before the review-gate migration). */
  points?: string | null;
  excluded: boolean;
  kind: ExamPartKind;
  partId: string;
  choices: readonly ExamChoice[];
}>;

export type ExamPart = Readonly<{ id: string; title: string; instructions: string; kind: ExamPartKind; questions: readonly ExamQuestion[] }>;

export type ExamDeparture = Readonly<{
  eventId: string;
  ordinal: number;
  questionId: string | null;
  outcome: "warned" | "kicked";
  nextQuestionId: string | null;
}>;

export type ExamAnswering = Readonly<{
  accountId: string;
  serverNow: string;
  title: string;
  instructions: string;
  attempt: ExamAttemptState;
  editor: Omit<ExamEditor, "token">;
  parts: readonly ExamPart[];
  excludedQuestionIds: readonly string[];
  answers: Readonly<Record<string, ExamAnswer>>;
  departures: readonly ExamDeparture[];
}>;

export type ExamBrief = Readonly<{ serverNow: string; attempt: ExamAttemptState; excludedQuestionIds: readonly string[] }>;

export type ExamTerminal = Readonly<{
  accountId: string;
  serverNow: string;
  attempt: ExamAttemptState;
  submission: Readonly<{ source: ExamSource; reason: FinalizationReason; submittedAt: string }> | null;
}>;

export type ExamEditorLostReason = "expired" | "replaced";
type Lost = Readonly<{ kind: "editor_lost"; reason: ExamEditorLostReason }>;
type Finalized = Readonly<{ kind: "finalized"; state: ExamTerminal }>;

export type ExamClaimOutcome = (Readonly<{ kind: "claimed" }> & ExamEditor) | Readonly<{ kind: "busy"; retryAfter: number }> | Finalized;
export type ExamReadOutcome = Readonly<{ kind: "state"; state: ExamAnswering }> | Lost | Finalized;
export type ExamRenewOutcome = Readonly<{ kind: "renewed"; expiresAt: string; state: ExamBrief }> | Lost | Finalized;
export type ExamReleaseOutcome = Readonly<{ kind: "released" }> | Lost | Finalized;

export type ExamAnswerPatch = Readonly<{ questionId: string; choiceId: string | null }> | Readonly<{ questionId: string; text: string | null }>;

export type ExamSaveOutcome =
  | Readonly<{ kind: "saved"; answersVersion: number; replayed: boolean; state: ExamBrief }>
  | Readonly<{ kind: "conflict"; answersVersion: number; state: ExamBrief }>
  | (Lost & Readonly<{ acknowledgedVersion: number | null }>)
  | (Finalized & Readonly<{ acknowledged: boolean }>);

export type ExamSubmitOutcome =
  | Readonly<{ kind: "submitted"; replayed: boolean; state: ExamTerminal }>
  | Readonly<{ kind: "finalized"; replayed: boolean; state: ExamTerminal }>
  | Readonly<{ kind: "source_conflict"; replayed: boolean; state: ExamTerminal }>
  | Readonly<{ kind: "conflict"; answersVersion: number; state: ExamBrief }>
  | Lost;

export type ExamDepartureOutcome =
  | Readonly<{ kind: "warned"; departure: ExamDeparture | null; state: ExamBrief }>
  | Readonly<{ kind: "duplicate"; departure: ExamDeparture | null; state: ExamBrief }>
  | Readonly<{ kind: "kicked"; departure: ExamDeparture | null; state: ExamTerminal }>
  | Readonly<{ kind: "finalized"; departure: ExamDeparture | null; state: ExamTerminal }>
  | Lost;

/** `expiresAt` is on this device's clock (server lifetime timed from when the request was sent). */
export type ExamImagesOutcome =
  | Readonly<{ kind: "urls"; urls: Readonly<Record<string, string>>; expiresAt: string }>
  | Readonly<{ kind: "editor_lost" }>
  | Readonly<{ kind: "finalized" }>;
export type ExamReviewImagesOutcome = Readonly<{ kind: "urls"; urls: Readonly<Record<string, string>>; expiresAt: string }> | Readonly<{ kind: "unavailable" }>;

/** `POST /commands` bodies: the web `data.ts` inputs without the path ids. */
export type ExamCommand =
  | Readonly<{ operation: "enter" | "claim"; token: string | null }>
  | Readonly<{ operation: "renew" | "read" | "release"; token: string }>
  | Readonly<{ operation: "save"; token: string; generation: number; expectedVersion: number; key: string; answers: readonly ExamAnswerPatch[] }>
  | Readonly<{ operation: "submit"; token: string; generation: number; expectedVersion: number; key: string }>
  | Readonly<{ operation: "departure"; token: string; generation: number; eventId: string; questionId: string | null }>;

// ---------------------------------------------------------------------------------------------
// Failures.

/**
 * Web `StudentExamErrorCode`, `uploads_pending` (explicit submit refused while an exam file upload is pending)
 * and the client-only `cancelled` (scope ended or caller aborted: never shown).
 */
export type ExamFailureCode =
  | "validation"
  | "forbidden"
  | "not_found"
  | "student_link_unavailable"
  | "content_unavailable"
  | "year_unavailable"
  | "not_open"
  | "not_eligible"
  | "source_conflict"
  | "unknown_question"
  | "question_excluded"
  | "idempotency_conflict"
  | "uploads_pending"
  | "refused"
  | "throttled"
  | "unavailable"
  | "cancelled";

export type ExamFailure = Readonly<{
  code: ExamFailureCode;
  message: string;
  /** Seconds, from `Retry-After` (throttled). */
  retryAfter: number | null;
  /** The write may have committed: resend the same body and key, never a changed one. */
  outcomeUnknown: boolean;
}>;

export const EXAM_MESSAGES: Readonly<Record<ExamFailureCode, string>> = {
  validation: "This exam link isn’t valid.",
  forbidden: "Sign in again to continue.",
  not_found: "This exam isn’t available.",
  student_link_unavailable: "Your exams in this academy aren’t available right now.",
  content_unavailable: "This exam isn’t available.",
  year_unavailable: "This academic year has closed.",
  not_open: "This exam isn’t open for new attempts.",
  not_eligible: "This exam isn’t assigned to you.",
  source_conflict: "Your work for this exam was already received.",
  unknown_question: "This question is no longer part of the exam.",
  question_excluded: "This question was removed from the exam.",
  idempotency_conflict: "Your answers couldn’t be saved. Reload the exam to continue.",
  uploads_pending: "Finish or remove the files still uploading, then submit again.",
  refused: "This exam can’t continue right now.",
  throttled: "Too many requests in a short time. Wait a moment and try again.",
  unavailable: "Could not reach the server. Check your connection and try again.",
  cancelled: "",
};

const REFUSALS = new Set<ExamFailureCode>([
  "validation", "not_found", "student_link_unavailable", "content_unavailable", "year_unavailable", "not_open", "not_eligible",
  "source_conflict", "unknown_question", "question_excluded", "idempotency_conflict", "uploads_pending", "throttled", "unavailable", "forbidden",
]);

function fail(code: ExamFailureCode, options: { retryAfter?: number | null; outcomeUnknown?: boolean; message?: string } = {}): ExamFailure {
  return Object.freeze({ code, message: options.message || EXAM_MESSAGES[code], retryAfter: options.retryAfter ?? null, outcomeUnknown: options.outcomeUnknown ?? false });
}

/**
 * Maps any thrown value from an exam call to one stable failure. `409 EXAM_REFUSED` carries the web code in
 * `details.reason`; transport problems and unreadable 2xx bodies are `unavailable` (retry the same command).
 */
export function examFailure(error: unknown): ExamFailure {
  if (!(error instanceof ApiError)) return fail("unavailable");
  const unknown = error.outcomeUnknown;
  switch (error.kind) {
    case "cancelled":
      return fail("cancelled", { outcomeUnknown: unknown });
    case "unauthenticated":
      return fail("forbidden");
    case "network":
    case "unreadable":
      return fail("unavailable", { outcomeUnknown: unknown });
  }
  const failure = error.failure;
  if (!failure) return fail("unavailable", { outcomeUnknown: unknown });
  const details = failure.details && typeof failure.details === "object" ? (failure.details as Record<string, unknown>) : null;
  const reason = typeof details?.reason === "string" ? details.reason : null;
  if (failure.code === "EXAM_REFUSED") {
    // An unknown reason is still a definitive refusal: show the server's student-facing message.
    const code = reason && REFUSALS.has(reason as ExamFailureCode) ? (reason as ExamFailureCode) : "refused";
    return fail(code, { message: failure.message, retryAfter: failure.retryAfter });
  }
  if (failure.code === "IDEMPOTENCY_CONFLICT") return fail("idempotency_conflict");
  if (failure.status === 429 || failure.code === "THROTTLED") return fail("throttled", { retryAfter: failure.retryAfter ?? 60 });
  if (failure.code === "LEARNING_UNAVAILABLE") return fail(reason === "no_current_year" ? "year_unavailable" : "student_link_unavailable");
  if (failure.code === "STUDENT_ACCOUNT_REQUIRED") return fail("forbidden", { message: "Sign in with a student account to continue." });
  if (failure.status === 404) return fail("not_found");
  if (failure.status === 400) return fail("validation");
  if (failure.status === 403) return fail("forbidden");
  // 409 without a known reason, 5xx and anything else: not a definitive answer about this command.
  return fail("unavailable", { outcomeUnknown: unknown || failure.status >= 500 });
}

/** Failures whose outcome is not definitive: retry the identical operation later. */
export function isRetryable(failure: ExamFailure) {
  return failure.code === "unavailable" || failure.code === "throttled";
}

// ---------------------------------------------------------------------------------------------
// Decoding. Any mismatch throws, which the client reports as `unreadable`.

function check(ok: unknown): asserts ok {
  if (!ok) throw new TypeError("Invalid exam response");
}
const obj = read.object;
const id = (v: unknown) => read.string(v, UUID);
const str = (v: unknown) => read.string(v);
const time = read.time;
const nullable = <T>(v: unknown, decode: (v: unknown) => T): T | null => (v === null || v === undefined ? null : decode(v));
const bool = (v: unknown) => {
  check(typeof v === "boolean");
  return v;
};
const int = (v: unknown, min = 0) => {
  check(typeof v === "number" && Number.isSafeInteger(v) && v >= min);
  return v;
};
const decimal = (v: unknown) => read.string(v, /^-?\d+(\.\d+)?$/);
const token = (v: unknown) => read.string(v, /^[0-9a-f]{64}$/);
function list<T>(v: unknown, decode: (v: unknown) => T): T[] {
  check(Array.isArray(v));
  return v.map(decode);
}
function distinct<T extends { id: string }>(xs: T[]) {
  check(new Set(xs.map((x) => x.id)).size === xs.length);
  return xs;
}
function https(v: unknown) {
  const url = read.string(v, /^https:\/\//);
  const parsed = new URL(url);
  check(!parsed.username && !parsed.password);
  return url;
}

function attempt(v: unknown): ExamAttempt {
  const r = obj(v);
  return {
    startedAt: time(r.startedAt),
    deadlineAt: time(r.deadlineAt),
    cutoffAt: time(r.cutoffAt),
    departureCount: int(r.departureCount),
    finalizedAt: nullable(r.finalizedAt, time),
    finalizationReason: nullable(r.finalizationReason, (x) => read.oneOf(x, ["submitted", "timer", "kicked", "window_closed"] as const)),
    superseded: bool(r.superseded),
  };
}

function attemptState(v: unknown): ExamAttemptState {
  const r = obj(v);
  return { ...attempt(r), id: id(r.id), answersVersion: int(r.answersVersion) };
}

export function decodeOverview(value: unknown, examId: string): ExamOverview {
  const r = obj(value);
  check(id(r.examId).toLowerCase() === examId.toLowerCase());
  const submission = nullable(r.submission, (x) => {
    const s = obj(x);
    return {
      source: read.oneOf(s.source, EXAM_SOURCES),
      reason: read.oneOf(s.reason, FINALIZATION_REASONS),
      submittedAt: time(s.submittedAt),
      processedAt: time(s.processedAt),
    };
  });
  const result = nullable(r.result, (x) => {
    const s = obj(x);
    return {
      total: decimal(s.total),
      maxScore: decimal(s.maxScore),
      publishedAt: time(s.publishedAt),
      corrected: bool(s.corrected),
      correctedAt: nullable(s.correctedAt, time),
    };
  });
  return {
    examId: r.examId as string,
    title: str(r.title),
    instructions: str(r.instructions),
    timeLimitMinutes: nullable(r.timeLimitMinutes, (x) => int(x, 1)),
    opensAt: nullable(r.opensAt, time),
    closesAt: nullable(r.closesAt, time),
    actualClosesAt: nullable(r.actualClosesAt, time),
    serverNow: time(r.serverNow),
    phase: read.oneOf(r.phase, EXAM_PHASES),
    action: read.oneOf(r.action, EXAM_ACTIONS),
    attempt: nullable(r.attempt, attempt),
    submission,
    result,
  };
}

function choices(v: unknown) {
  return distinct(list(v, (x) => {
    const c = obj(x);
    return { id: id(c.id), label: str(c.label) };
  }));
}

function reviewAnswer(v: unknown): ExamReviewAnswer {
  const r = obj(v);
  switch (read.oneOf(r.state, ["choice", "text", "blank", "paper_work"] as const)) {
    case "choice":
      return { state: "choice", choiceId: id(r.choiceId) };
    case "text":
      return { state: "text", text: str(r.text) };
    case "blank":
      return { state: "blank" };
    case "paper_work":
      return { state: "paper_work" };
  }
}

export function decodeReview(value: unknown): ExamReview {
  const r = obj(value);
  const base = { accountId: id(r.accountId), serverNow: time(r.serverNow) };
  if (r.status === "unavailable") {
    return { status: "unavailable", ...base, reason: read.oneOf(r.reason, ["not_submitted", "awaiting_closure", "awaiting_result"] as const) };
  }
  check(r.status === "available");
  const parts = distinct(list(r.parts, (x) => {
    const p = obj(x);
    const kind = read.oneOf(p.kind, EXAM_PART_KINDS);
    return {
      id: id(p.id),
      title: str(p.title),
      instructions: str(p.instructions),
      kind,
      questions: list(p.questions, (y) => {
        const q = obj(y);
        const options = choices(q.choices);
        const answer = reviewAnswer(q.answer);
        const correctChoiceId = nullable(q.correctChoiceId, id);
        check(answer.state !== "choice" || options.some((c) => c.id === answer.choiceId));
        check(correctChoiceId === null || options.some((c) => c.id === correctChoiceId));
        return {
          id: id(q.id),
          number: int(q.number, 1),
          prompt: str(q.prompt),
          excluded: bool(q.excluded),
          kind: read.oneOf(q.kind, EXAM_PART_KINDS),
          choices: options,
          answer,
          correctChoiceId,
          modelAnswer: str(q.modelAnswer),
        };
      }),
    };
  }));
  distinct(parts.flatMap((p) => p.questions));
  return { status: "available", ...base, source: read.oneOf(r.source, EXAM_SOURCES), notes: str(r.notes), parts };
}

function editor(r: Record<string, unknown>): ExamEditor {
  return {
    token: token(r.token),
    generation: int(r.generation, 1),
    expiresAt: time(r.expiresAt),
    heartbeatSeconds: int(r.heartbeatSeconds, 1),
    leaseSeconds: int(r.leaseSeconds, 1),
  };
}

export function decodeEntry(value: unknown): ExamEntry {
  const r = obj(value);
  const e = nullable(r.editor, (x): ExamEntryEditor => {
    const s = obj(x);
    if (s.status === "busy") return { status: "busy", retryAfter: int(s.retryAfter) };
    check(s.status === "claimed");
    return { status: "claimed", ...editor(s) };
  });
  return { attempt: attemptState(r.attempt), active: bool(r.active), editor: e };
}

function brief(v: unknown): ExamBrief {
  const r = obj(v);
  return { serverNow: time(r.serverNow), attempt: attemptState(r.attempt), excludedQuestionIds: list(r.excludedQuestionIds, id) };
}

function terminal(v: unknown): ExamTerminal {
  const r = obj(v);
  const submission = nullable(r.submission, (x) => {
    const s = obj(x);
    return { source: read.oneOf(s.source, EXAM_SOURCES), reason: read.oneOf(s.reason, FINALIZATION_REASONS), submittedAt: time(s.submittedAt) };
  });
  return { accountId: id(r.accountId), serverNow: time(r.serverNow), attempt: attemptState(r.attempt), submission };
}

function departure(v: unknown): ExamDeparture {
  const r = obj(v);
  return {
    eventId: id(r.eventId),
    ordinal: int(r.ordinal, 1),
    questionId: nullable(r.questionId, id),
    outcome: read.oneOf(r.outcome, ["warned", "kicked"] as const),
    nextQuestionId: nullable(r.nextQuestionId, id),
  };
}

function answering(v: unknown): ExamAnswering {
  const r = obj(v);
  const parts = distinct(list(r.parts, (x) => {
    const p = obj(x);
    const partId = id(p.id);
    const kind = read.oneOf(p.kind, EXAM_PART_KINDS);
    return {
      id: partId,
      title: str(p.title),
      instructions: str(p.instructions),
      kind,
      questions: list(p.questions, (y) => {
        const q = obj(y);
        check(id(q.partId) === partId);
        return {
          id: id(q.id),
          number: int(q.number, 1),
          prompt: str(q.prompt),
          points: nullable(q.points, decimal),
          excluded: bool(q.excluded),
          kind: read.oneOf(q.kind, EXAM_PART_KINDS),
          partId,
          choices: choices(q.choices),
        };
      }),
    };
  }));
  const questions = distinct(parts.flatMap((p) => p.questions));
  const raw = obj(r.answers);
  const answers: Record<string, ExamAnswer> = {};
  for (const [questionId, x] of Object.entries(raw)) {
    const question = questions.find((q) => q.id === questionId);
    check(question);
    const a = obj(x);
    const choiceId = nullable(a.choiceId, id);
    const text = nullable(a.text, str);
    check(choiceId === null || question.choices.some((c) => c.id === choiceId));
    check(text === null || text.length <= 10_000);
    answers[questionId] = { choiceId, text };
  }
  const e = obj(r.editor);
  return {
    accountId: id(r.accountId),
    serverNow: time(r.serverNow),
    title: str(r.title),
    instructions: str(r.instructions),
    attempt: attemptState(r.attempt),
    editor: { generation: int(e.generation, 1), expiresAt: time(e.expiresAt), heartbeatSeconds: int(e.heartbeatSeconds, 1), leaseSeconds: int(e.leaseSeconds, 1) },
    parts,
    excludedQuestionIds: list(r.excludedQuestionIds, id),
    answers,
    departures: list(r.departures, departure),
  };
}

function lost(r: Record<string, unknown>): Lost {
  return { kind: "editor_lost", reason: read.oneOf(r.reason, ["expired", "replaced"] as const) };
}

/** Decodes a `/commands` response for the operation that was sent. */
export function decodeCommand(operation: "enter", value: unknown): ExamEntry;
export function decodeCommand(operation: "claim", value: unknown): ExamClaimOutcome;
export function decodeCommand(operation: "read", value: unknown): ExamReadOutcome;
export function decodeCommand(operation: "renew", value: unknown): ExamRenewOutcome;
export function decodeCommand(operation: "release", value: unknown): ExamReleaseOutcome;
export function decodeCommand(operation: "save", value: unknown): ExamSaveOutcome;
export function decodeCommand(operation: "submit", value: unknown): ExamSubmitOutcome;
export function decodeCommand(operation: "departure", value: unknown): ExamDepartureOutcome;
export function decodeCommand(operation: ExamCommand["operation"], value: unknown): unknown;
export function decodeCommand(operation: ExamCommand["operation"], value: unknown): unknown {
  if (operation === "enter") return decodeEntry(value);
  const r = obj(value);
  const kind = str(r.kind);
  if (kind === "editor_lost" && operation !== "claim") {
    if (operation === "save") return { ...lost(r), acknowledgedVersion: nullable(r.acknowledgedVersion, int) };
    return lost(r);
  }
  if (kind === "finalized" && operation !== "submit" && operation !== "departure") {
    const result = { kind: "finalized" as const, state: terminal(r.state) };
    return operation === "save" ? { ...result, acknowledged: bool(r.acknowledged) } : result;
  }
  switch (operation) {
    case "claim":
      if (kind === "busy") return { kind, retryAfter: int(r.retryAfter) };
      check(kind === "claimed");
      return { kind, ...editor(r) };
    case "read":
      check(kind === "state");
      return { kind, state: answering(r.state) };
    case "renew":
      check(kind === "renewed");
      return { kind, expiresAt: time(r.expiresAt), state: brief(r.state) };
    case "release":
      check(kind === "released");
      return { kind };
    case "save":
      check(kind === "saved" || kind === "conflict");
      return kind === "saved"
        ? { kind, answersVersion: int(r.answersVersion), replayed: bool(r.replayed), state: brief(r.state) }
        : { kind, answersVersion: int(r.answersVersion), state: brief(r.state) };
    case "submit":
      if (kind === "conflict") return { kind, answersVersion: int(r.answersVersion), state: brief(r.state) };
      check(kind === "submitted" || kind === "finalized" || kind === "source_conflict");
      return { kind, replayed: bool(r.replayed), state: terminal(r.state) };
    case "departure": {
      const event = nullable(r.departure, departure);
      if (kind === "warned" || kind === "duplicate") return { kind, departure: event, state: brief(r.state) };
      check(kind === "kicked" || kind === "finalized");
      return { kind, departure: event, state: terminal(r.state) };
    }
  }
}

/** Image signing: `{kind:"urls", urls, expiresInSeconds}`; urls only for requested ids, HTTPS, ≤ 10 minutes. */
export function decodeImages(value: unknown, imageIds: readonly string[], sentAt: number, review: true): ExamReviewImagesOutcome;
export function decodeImages(value: unknown, imageIds: readonly string[], sentAt: number, review: false): ExamImagesOutcome;
export function decodeImages(value: unknown, imageIds: readonly string[], sentAt: number, review: boolean): ExamImagesOutcome | ExamReviewImagesOutcome {
  const r = obj(value);
  if (r.kind !== "urls") {
    check(review ? r.kind === "unavailable" : r.kind === "editor_lost" || r.kind === "finalized");
    return { kind: r.kind } as ExamImagesOutcome | ExamReviewImagesOutcome;
  }
  const seconds = int(r.expiresInSeconds, 1);
  check(seconds <= 600);
  const raw = obj(r.urls);
  const urls: Record<string, string> = {};
  for (const key of imageIds) if (Object.hasOwn(raw, key)) urls[id(key)] = https(raw[key]);
  return { kind: "urls", urls, expiresAt: new Date(sentAt + seconds * 1000).toISOString() };
}

// ---------------------------------------------------------------------------------------------
// Service.

export type ExamCall = Readonly<{ scope: AccountScope; academyId: string; examId: string; signal?: AbortSignal }>;

/**
 * The exam transport. Every method throws `ApiError` (map with `examFailure`). Writes that carry a `key` or
 * `eventId` send it as the Idempotency-Key too; a retry must resend the identical command.
 */
export interface ExamsService {
  overview(call: ExamCall): Promise<ExamOverview>;
  review(call: ExamCall): Promise<ExamReview>;
  command<C extends ExamCommand>(call: ExamCall, command: C): Promise<CommandReply<C>>;
  images(call: ExamCall, token: string, imageIds: readonly string[]): Promise<ExamImagesOutcome>;
  reviewImages(call: ExamCall, imageIds: readonly string[]): Promise<ExamReviewImagesOutcome>;
  /** A fresh UUID for a save/submit key or departure event id. */
  newId(): string;
}

export type CommandReply<C extends ExamCommand> = C["operation"] extends infer O
  ? O extends "enter" ? ExamEntry
  : O extends "claim" ? ExamClaimOutcome
  : O extends "read" ? ExamReadOutcome
  : O extends "renew" ? ExamRenewOutcome
  : O extends "release" ? ExamReleaseOutcome
  : O extends "save" ? ExamSaveOutcome
  : O extends "submit" ? ExamSubmitOutcome
  : O extends "departure" ? ExamDepartureOutcome
  : never
  : never;

/** The exam's API path. Throws `ApiError("rejected")` for an identifier that is not a UUID. */
export function examPath(call: Pick<ExamCall, "academyId" | "examId">, ...rest: string[]) {
  if (!UUID.test(call.academyId) || !UUID.test(call.examId)) throw new ApiError("rejected", { message: "Invalid exam path." });
  return apiPath("api", "v1", "student", "academies", call.academyId, "exams", call.examId, ...rest);
}

export class ApiExamsService implements ExamsService {
  private readonly api: ApiClient;
  private readonly now: () => number;

  constructor(api: ApiClient, now: () => number = Date.now) {
    this.api = api;
    this.now = now;
  }

  newId() {
    return this.api.newIdempotencyKey() as string;
  }

  async overview(call: ExamCall) {
    return this.api.get(examPath(call), { scope: call.scope, signal: call.signal, decode: (v) => decodeOverview(v, call.examId) });
  }

  async review(call: ExamCall) {
    return this.api.get(examPath(call, "review"), { scope: call.scope, signal: call.signal, decode: decodeReview });
  }

  async command<C extends ExamCommand>(call: ExamCall, command: C): Promise<CommandReply<C>> {
    const key = "key" in command ? command.key : "eventId" in command ? command.eventId : null;
    return this.api.post(examPath(call, "commands"), command, key as IdempotencyKey | null, {
      scope: call.scope,
      signal: call.signal,
      decode: (v) => decodeCommand(command.operation, v) as CommandReply<C>,
    });
  }

  async images(call: ExamCall, token: string, imageIds: readonly string[]) {
    const ids = [...new Set(imageIds)];
    const sentAt = this.now();
    return this.api.post(examPath(call, "images"), { token, imageIds: ids }, null, {
      scope: call.scope,
      signal: call.signal,
      decode: (v) => decodeImages(v, ids, sentAt, false),
    });
  }

  async reviewImages(call: ExamCall, imageIds: readonly string[]) {
    const ids = [...new Set(imageIds)];
    const sentAt = this.now();
    return this.api.post(examPath(call, "review", "images"), { imageIds: ids }, null, {
      scope: call.scope,
      signal: call.signal,
      decode: (v) => decodeImages(v, ids, sentAt, true),
    });
  }
}
