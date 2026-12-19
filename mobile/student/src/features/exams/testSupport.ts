import type {
  CommandReply, ExamAnswering, ExamAttemptState, ExamCall, ExamCommand, ExamImagesOutcome, ExamOverview, ExamReview,
  ExamReviewImagesOutcome, ExamsService, ExamTerminal, FinalizationReason,
} from "../../api/exams.ts";
import { ApiError } from "../../api/client.ts";

/** Deterministic UUIDs for tests. */
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ACCOUNT = uuid(1);
export const ACADEMY = uuid(2);
export const EXAM = uuid(3);
export const ATTEMPT = uuid(4);
export const TOKEN = "a".repeat(64);
export const TOKEN2 = "b".repeat(64);
export const Q = [uuid(101), uuid(102), uuid(103), uuid(104)];
export const C = [uuid(201), uuid(202), uuid(203), uuid(204)];

export function attempt(patch: Partial<ExamAttemptState> = {}): ExamAttemptState {
  return {
    id: ATTEMPT, startedAt: "2026-12-16T10:00:00.000Z", deadlineAt: "2026-12-16T11:00:00.000Z", cutoffAt: "2026-12-16T11:00:00.000Z",
    departureCount: 0, finalizedAt: null, finalizationReason: null, superseded: false, answersVersion: 0, ...patch,
  };
}

export const NOW = "2026-12-16T10:10:00.000Z";

export function answering(patch: Partial<ExamAnswering> = {}): ExamAnswering {
  return {
    accountId: ACCOUNT, serverNow: NOW, title: "Final", instructions: "", attempt: attempt(),
    editor: { generation: 1, expiresAt: "2026-12-16T10:11:00.000Z", heartbeatSeconds: 20, leaseSeconds: 60 },
    parts: [
      { id: uuid(301), title: "Part 1", instructions: "", kind: "question_sheet", questions: [
        { id: Q[0]!, number: 1, prompt: "One", points: "2.00", excluded: false, kind: "question_sheet", partId: uuid(301), choices: [{ id: C[0]!, label: "A" }, { id: C[1]!, label: "B" }] },
        { id: Q[1]!, number: 2, prompt: "Two", points: null, excluded: false, kind: "question_sheet", partId: uuid(301), choices: [{ id: C[2]!, label: "A" }, { id: C[3]!, label: "B" }] },
      ] },
      { id: uuid(302), title: "Part 2", instructions: "", kind: "written_work", questions: [
        { id: Q[2]!, number: 3, prompt: "Three", points: null, excluded: false, kind: "written_work", partId: uuid(302), choices: [] },
        { id: Q[3]!, number: 4, prompt: "Four", points: null, excluded: false, kind: "written_work", partId: uuid(302), choices: [] },
      ] },
    ],
    excludedQuestionIds: [], answers: {}, departures: [], ...patch,
  };
}

export function terminal(patch: Partial<ExamAttemptState> = {}, reason: FinalizationReason = "submitted"): ExamTerminal {
  return {
    accountId: ACCOUNT, serverNow: NOW, attempt: attempt({ finalizedAt: NOW, finalizationReason: reason === "physical" ? null : reason, ...patch }),
    submission: { source: "online", reason, submittedAt: NOW },
  };
}

export function overview(patch: Partial<ExamOverview> = {}): ExamOverview {
  return {
    examId: EXAM, title: "Final", instructions: "Read carefully", timeLimitMinutes: 60, opensAt: "2026-12-16T09:00:00.000Z",
    closesAt: "2026-12-16T12:00:00.000Z", actualClosesAt: "2026-12-16T12:02:00.000Z", serverNow: NOW, phase: "open", action: "start",
    attempt: null, submission: null, result: null, ...patch,
  };
}

export const brief = (a: Partial<ExamAttemptState> = {}, serverNow = NOW) => ({ serverNow, attempt: attempt(a), excludedQuestionIds: [] as string[] });

export function refused(reason: string, message = "Refused") {
  return new ApiError("rejected", { failure: { status: 409, code: "EXAM_REFUSED", message, requestId: null, retryAfter: null, details: { reason } } });
}

export const offline = (outcomeUnknown = true) => new ApiError("network", { outcomeUnknown });

type Handler = (command: ExamCommand) => unknown | Promise<unknown>;

/** A scripted exam service: `handle` answers commands (return a value or throw). Every call is recorded. */
export class FakeExams implements ExamsService {
  commands: ExamCommand[] = [];
  overviews = 0;
  reviews = 0;
  handle: Handler = () => { throw offline(); };
  overviewValue: ExamOverview | ((call: ExamCall) => ExamOverview | Promise<ExamOverview>) = overview();
  reviewValue: ExamReview | Error | (() => Promise<ExamReview>) = { status: "unavailable", accountId: ACCOUNT, serverNow: NOW, reason: "awaiting_result" };
  private ids = 900;

  newId() {
    return uuid(this.ids++);
  }

  async overview(call: ExamCall) {
    this.overviews += 1;
    return typeof this.overviewValue === "function" ? this.overviewValue(call) : this.overviewValue;
  }

  async review(_call: ExamCall) {
    this.reviews += 1;
    if (this.reviewValue instanceof Error) throw this.reviewValue;
    return typeof this.reviewValue === "function" ? this.reviewValue() : this.reviewValue;
  }

  async command<Cmd extends ExamCommand>(_call: ExamCall, command: Cmd): Promise<CommandReply<Cmd>> {
    this.commands.push(structuredClone(command));
    return (await this.handle(command)) as CommandReply<Cmd>;
  }

  async images(): Promise<ExamImagesOutcome> {
    return { kind: "urls", urls: {}, expiresAt: NOW };
  }

  async reviewImages(): Promise<ExamReviewImagesOutcome> {
    return { kind: "unavailable" };
  }

  ops() {
    return this.commands.map((command) => command.operation);
  }
}

/** Manual timers and a monotonic clock. */
export class FakeClock {
  time = 0;
  private timers = new Map<number, { at: number; run: () => void }>();
  private next = 1;

  now = () => this.time;

  setTimer = (run: () => void, ms: number): unknown => {
    const id = this.next++;
    this.timers.set(id, { at: this.time + ms, run });
    return id;
  };

  clearTimer = (handle: unknown) => void this.timers.delete(handle as number);

  get pending() {
    return this.timers.size;
  }

  /** Advances time, running due timers in order and letting promises settle between them. */
  async advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      await settle();
      const due = [...this.timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.time = Math.max(this.time, due[1].at);
      due[1].run();
    }
    this.time = end;
    await settle();
  }
}

export async function settle(rounds = 20) {
  for (let i = 0; i < rounds; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}
