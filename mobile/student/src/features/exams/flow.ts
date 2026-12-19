import {
  EXAM_MESSAGES, examFailure, type ExamCall, type ExamClaimOutcome, type ExamEditor, type ExamFailure, type ExamOverview, type ExamReview,
  type ExamReviewImagesOutcome, type ExamsService, type ExamTerminal,
} from "../../api/exams.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { AbsenceClassifier, NO_EVIDENCE, readHints, type AbsenceHints, type AppLifecycleState, type PresentationKind, type PresentationSource } from "./departures.ts";
import type { EditorTokenStore, JournalStore } from "./journal.ts";
import { overviewView, reviewEligible, reviewUnavailable } from "./overview.ts";
import { ExamSession, type ExamAttachmentsPort } from "./session.ts";

/**
 * One open exam screen (docs/exams.md#flow): the overview, the explicit Start/Resume, the busy state without
 * takeover, the answering session with lifecycle-based departures, the receipt and the gated review.
 *
 * - `load()` only reads the overview. Nothing starts until the student presses Start or Resume (`start()`).
 * - Entry resumes the same attempt with its original deadline; another live editor yields `busy` and only a
 *   status recheck (`recheck()`), never a takeover.
 * - The account scope ending (sign-out, account change) revokes everything at once.
 */

export type FlowStage = "loading" | "overview" | "entering" | "busy" | "answering" | "finished" | "failed";

export type ReviewState =
  | Readonly<{ status: "idle" | "loading" }>
  | Readonly<{ status: "locked" }>
  | Readonly<{ status: "loaded"; review: ExamReview }>
  | Readonly<{ status: "failed"; failure: ExamFailure }>;

export type FlowSnapshot = Readonly<{
  stage: FlowStage;
  overview: ExamOverview | null;
  refreshing: boolean;
  /** Stage `failed`, or a non-blocking problem shown beside the overview (a refused start, a failed refresh). */
  failure: ExamFailure | null;
  /** Seconds before the busy claim may be free (stage `busy`). */
  busyRetryAfter: number | null;
  session: ExamSession | null;
  /** The confirmed finalization (stage `finished`). */
  receipt: ExamTerminal | null;
  review: ReviewState;
}>;

function isTransientExamFailure(failure: ExamFailure): boolean {
  return failure.code === "unavailable" || failure.code === "throttled";
}

export function entryAction({ stage, overview, failure }: FlowSnapshot) {
  if (stage !== "overview" || !overview || (failure && !isTransientExamFailure(failure))) return null;
  return overviewView(overview).primary;
}

export function reviewEntry({ overview, review }: FlowSnapshot) {
  if (review.status === "locked") return { status: "locked", detail: "Answer review isn’t available" } as const;
  if (review.status === "failed" && !isTransientExamFailure(review.failure)) return { status: "locked", detail: review.failure.message } as const;
  if (review.status === "loaded" && review.review.status === "unavailable") {
    return { status: "locked", detail: reviewUnavailable[review.review.reason] } as const;
  }
  if (!reviewEligible(overview)) return { status: "locked", detail: null } as const;
  if (review.status === "loaded" && review.review.status === "available") return { status: "open", review: review.review } as const;
  if (review.status === "loading") return { status: "checking" } as const;
  return { status: "ready", warning: review.status === "failed" ? review.failure.message : null } as const;
}

/** Lifecycle transitions (React Native `AppState`). */
export type LifecycleSource = Readonly<{ subscribe(listener: (state: AppLifecycleState) => void): () => void }>;

/**
 * Native observations for one absence: `begin` on leaving, `end` on return. A missing probe, a throw from either,
 * a malformed result or no answer within `PROBE_TIMEOUT_MS` leaves the absence unclassified (never counted).
 */
export type AbsenceProbe = Readonly<{ begin(): void; end(): Promise<AbsenceHints> }>;

export const PROBE_TIMEOUT_MS = 2_000;

export type FlowDeps = Readonly<{
  service: ExamsService;
  call: Readonly<{ scope: AccountScope; academyId: string; examId: string }>;
  journal: JournalStore | null;
  tokens: EditorTokenStore | null;
  lifecycle?: LifecycleSource;
  absence?: AbsenceProbe;
  /** Other presentation registries (exam uploads picker). */
  presentations?: readonly PresentationSource[];
  /** Keeps the screen awake while answering, so auto-lock never interrupts an attempt. */
  keepAwake?: (on: boolean) => void;
  attachments?: ExamAttachmentsPort;
  /** Monotonic milliseconds (default: `performance.now`). */
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}>;

const monotonic = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const systemSetTimer = (run: () => void, ms: number): unknown => setTimeout(run, ms);
const systemClearTimer = (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>);


export class ExamFlow {
  private readonly deps: FlowDeps;
  private readonly now: () => number;
  private readonly call: ExamCall;
  private readonly classifier: AbsenceClassifier;
  private state: FlowSnapshot = { stage: "loading", overview: null, refreshing: false, failure: null, busyRetryAfter: null, session: null, receipt: null, review: { status: "idle" } };
  private readonly overviewRequest = new LatestRequest();
  private readonly reviewRequest = new LatestRequest();
  private listeners = new Set<() => void>();
  private stopLifecycle: (() => void) | null = null;
  private stopSession: (() => void) | null = null;
  /** `begin` failed for the open absence: its evidence cannot be trusted. */
  private beginFailed = false;
  private overviewClock: { server: number; mono: number } | null = null;
  private disposed = false;
  private entering = false;
  private readonly onScopeEnd = () => this.revoke();

  constructor(deps: FlowDeps) {
    this.deps = deps;
    this.now = deps.now ?? monotonic;
    this.call = { scope: deps.call.scope, academyId: deps.call.academyId, examId: deps.call.examId };
    this.classifier = new AbsenceClassifier(this.now, deps.presentations ?? []);
    deps.call.scope.signal.addEventListener("abort", this.onScopeEnd);
  }

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(patch: Partial<FlowSnapshot>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  private get live() {
    return !this.disposed && this.call.scope.isActive;
  }

  private get accountId() {
    return this.call.scope.userId;
  }

  /** Server time now (interpolated from the last overview), for the overview's countdown. */
  serverNow(): number | null {
    if (!this.overviewClock) return null;
    return this.overviewClock.server + (this.now() - this.overviewClock.mono);
  }

  // -------------------------------------------------------------------------------------------
  // Overview.

  /** Reads the overview. Never starts an attempt or moves a deadline. */
  load(): Promise<void> {
    return this.readOverview();
  }

  private async readOverview(refusal: ExamFailure | null = null): Promise<void> {
    const { stage, failure: previousFailure } = this.state;
    if (!this.live || stage === "entering" || stage === "answering" || stage === "busy") return;
    const request = this.overviewRequest.begin();
    this.set({ refreshing: stage !== "loading" });
    try {
      const overview = await this.deps.service.overview({ ...this.call, signal: request.signal });
      if (!this.live || !request.isCurrent()) return;
      const server = Date.parse(overview.serverNow);
      if (Number.isFinite(server)) this.overviewClock = { server, mono: this.now() };
      const review = this.state.review;
      const resetReview = !reviewEligible(overview) || review.status === "locked" || review.status === "failed" ||
        (review.status === "loaded" && review.review.status === "unavailable");
      if (resetReview) this.reviewRequest.cancel();
      this.set({
        overview, stage: stage === "finished" ? stage : "overview", refreshing: false,
        failure: overview.submission ? null : refusal, review: resetReview ? { status: "idle" } : review,
      });
    } catch (error) {
      if (!this.live || !request.isCurrent()) return;
      const failure = examFailure(error);
      if (failure.code === "cancelled") this.set({ refreshing: false });
      else if (isTransientExamFailure(failure) && (this.state.overview || stage === "finished")) {
        const keepEntryFailure = stage === "overview" && previousFailure &&
          (previousFailure.outcomeUnknown || !isTransientExamFailure(previousFailure));
        this.set({ refreshing: false, failure: keepEntryFailure ? previousFailure : failure });
      } else {
        this.reviewRequest.cancel();
        this.set({ stage: "failed", refreshing: false, failure, overview: null, receipt: null, review: { status: "idle" } });
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Entry.

  /** The explicit Start or Resume. Same attempt and original deadline on every repeat; no takeover. */
  async start(): Promise<void> {
    if (!this.live || this.entering || this.state.refreshing || this.state.session || !entryAction(this.state)) return;
    this.entering = true;
    this.set({ stage: "entering", failure: null });
    try {
      const recovery = await this.storedToken();
      if (!this.live) return;
      let entry;
      try {
        entry = await this.deps.service.command(this.call, { operation: "enter", token: recovery });
      } catch (error) {
        await this.refused(examFailure(error));
        return;
      }
      if (!this.live) return;
      if (entry.editor?.status === "claimed") {
        this.open(entry.editor);
        return;
      }
      if (entry.editor?.status === "busy") {
        this.set({ stage: "busy", busyRetryAfter: entry.editor.retryAfter });
        return;
      }
      // Finalized or no longer active: the overview shows the receipt.
      await this.clearToken();
      if (!this.live) return;
      this.set({ stage: "finished" });
      await this.load();
    } finally {
      this.entering = false;
    }
  }

  /** Busy: check again whether the other editor's lease ended. Never a takeover. */
  async recheck(): Promise<void> {
    if (!this.live || this.state.stage !== "busy" || this.entering) return;
    this.entering = true;
    try {
      let outcome: ExamClaimOutcome;
      try {
        const token = await this.storedToken();
        if (!this.live) return;
        outcome = await this.deps.service.command(this.call, { operation: "claim", token });
      } catch (error) {
        const failure = examFailure(error);
        if (failure.code === "cancelled" || !this.live) return;
        if (isTransientExamFailure(failure)) { this.set({ failure }); return; }
        await this.refused(failure);
        return;
      }
      if (!this.live) return;
      if (outcome.kind === "claimed") this.open(outcome);
      else if (outcome.kind === "busy") this.set({ busyRetryAfter: outcome.retryAfter, failure: null });
      else {
        await this.clearToken();
        if (!this.live) return;
        const receipt = outcome.state.accountId === this.accountId ? outcome.state : null;
        this.set({ stage: "finished", receipt, busyRetryAfter: null, failure: null });
        await this.load();
      }
    } finally {
      this.entering = false;
    }
  }

  private async refused(failure: ExamFailure) {
    if (!this.live) return;
    if (failure.code === "cancelled") { this.set({ stage: "overview" }); return; }
    if (failure.code === "forbidden") { this.set({ stage: "failed", failure, overview: null }); return; }
    this.set({ stage: "overview", failure });
    // The refusal may reflect a changed state (closed for new starts, already received): show it.
    if (!isTransientExamFailure(failure)) await this.readOverview(failure);
  }

  private open(editor: ExamEditor) {
    void this.saveToken(editor.token);
    const session = new ExamSession({
      service: this.deps.service,
      call: this.call,
      journal: this.deps.journal,
      token: editor.token,
      generation: editor.generation,
      heartbeatSeconds: editor.heartbeatSeconds,
      onToken: (token) => void this.saveToken(token),
      now: this.now,
      setTimer: this.deps.setTimer ?? systemSetTimer,
      clearTimer: this.deps.clearTimer ?? systemClearTimer,
      beginPresentation: () => this.classifier.beginPresentation(),
      attachments: this.deps.attachments,
    });
    this.stopSession = session.subscribe(() => this.observe(session));
    this.set({ stage: "answering", session, busyRetryAfter: null, failure: null });
    this.deps.keepAwake?.(true);
    this.watchLifecycle();
    void session.start();
  }

  private observe(session: ExamSession) {
    const snapshot = session.getSnapshot();
    if (snapshot.phase === "finished" && this.state.stage === "answering") {
      this.endAnswering();
      void this.clearToken();
      this.set({ stage: "finished", receipt: snapshot.terminal });
      // The overview now carries the receipt, the official result when published, and review eligibility.
      void this.load();
    } else if (snapshot.phase === "blocked" && snapshot.block?.reason !== "busy") {
      this.deps.keepAwake?.(false);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Lifecycle and departures.

  /** Runs an app-initiated presentation (camera, photos, scanner, document picker, share) without counting it. */
  async exempt<T>(_kind: PresentationKind, run: () => Promise<T>): Promise<T> {
    const end = this.classifier.beginPresentation();
    try {
      return await run();
    } finally {
      end();
    }
  }

  private watchLifecycle() {
    if (this.stopLifecycle || !this.deps.lifecycle) return;
    this.stopLifecycle = this.deps.lifecycle.subscribe((state) => void this.transition(state));
  }

  private async transition(state: AppLifecycleState) {
    const session = this.state.session;
    if (!session || !this.live) return;
    const away = this.classifier.away;
    const result = this.classifier.transition(state, () => ({ armed: session.departureArmed, questionId: session.departureQuestion }));
    if (!away && this.classifier.away) {
      this.beginFailed = false;
      try { this.deps.absence?.begin(); } catch { this.beginFailed = true; }
    }
    if (result !== "returned") return;
    const hints = await this.probe();
    if (!this.live || this.state.session !== session) return;
    const classification = this.classifier.classify(hints);
    if (classification?.kind === "departure") void session.recordDeparture(classification.candidate.questionId);
    session.resync();
  }

  /** The native evidence for the absence that just ended, or `NO_EVIDENCE`. */
  private async probe(): Promise<AbsenceHints> {
    const probe = this.deps.absence;
    const failed = this.beginFailed;
    this.beginFailed = false;
    if (!probe) return NO_EVIDENCE;
    let handle: unknown;
    try {
      const timeout = new Promise<null>((resolve) => { handle = (this.deps.setTimer ?? systemSetTimer)(() => resolve(null), PROBE_TIMEOUT_MS); });
      const hints = readHints(await Promise.race([probe.end(), timeout]));
      return failed ? { ...hints, tracked: false } : hints;
    } catch {
      return NO_EVIDENCE;
    } finally {
      (this.deps.clearTimer ?? systemClearTimer)(handle);
    }
  }

  private endAnswering() {
    this.stopLifecycle?.();
    this.stopLifecycle = null;
    this.classifier.reset();
    this.deps.keepAwake?.(false);
  }

  // -------------------------------------------------------------------------------------------
  // Review.

  /** The gated review: the server decides (qualifying submission, closure, release, published result, authority). */
  async review(): Promise<ReviewState> {
    if (!this.live) return this.state.review;
    const request = this.reviewRequest.begin();
    this.set({ review: { status: "loading" } });
    try {
      const review = await this.deps.service.review({ ...this.call, signal: request.signal });
      if (!this.live || !request.isCurrent()) return this.state.review;
      if (review.accountId !== this.accountId) throw new TypeError("account mismatch");
      this.set({ review: { status: "loaded", review } });
    } catch (error) {
      const failure = examFailure(error);
      if (!this.live || !request.isCurrent()) return this.state.review;
      this.set({ review: failure.code === "cancelled" ? { status: "idle" } : { status: "failed", failure } });
    }
    return this.state.review;
  }

  clearReview = () => {
    this.reviewRequest.cancel();
    if (this.state.review.status !== "idle") this.set({ review: { status: "idle" } });
  };

  /** Images in an available review. A denial drops the review immediately, without reopening it. */
  async reviewImages(imageIds: readonly string[]): Promise<ExamReviewImagesOutcome | null> {
    const review = this.state.review;
    if (!this.live || review.status !== "loaded" || review.review.status !== "available" || imageIds.length === 0) return null;
    try {
      const outcome = await this.deps.service.reviewImages(this.call, imageIds.slice(0, 20));
      if (!this.live || this.state.review !== review) return null;
      if (outcome.kind === "unavailable") this.set({ review: { status: "locked" } });
      return outcome;
    } catch (error) {
      const failure = examFailure(error);
      if (this.live && this.state.review === review && failure.code !== "cancelled" && !isTransientExamFailure(failure)) {
        this.set({ review: { status: "failed", failure } });
      }
      return null;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Tokens.

  private async storedToken() {
    try {
      return (await this.deps.tokens?.get(this.accountId, this.call.examId)) ?? null;
    } catch {
      return null;
    }
  }

  private async saveToken(token: string) {
    if (!this.live) return;
    try { await this.deps.tokens?.set(this.accountId, this.call.examId, token); } catch { /* A restart then waits out the lease. */ }
  }

  private async clearToken() {
    try { await this.deps.tokens?.delete(this.accountId, this.call.examId); } catch { /* Best effort. */ }
  }

  // -------------------------------------------------------------------------------------------
  // The end.

  /** The account's authority ended: drop the material and stop every request. */
  revoke() {
    if (this.disposed) return;
    this.state.session?.revoke();
    this.endAnswering();
    this.stopSession?.();
    this.stopSession = null;
    this.set({ stage: "failed", refreshing: false, failure: { code: "forbidden", message: EXAM_MESSAGES.forbidden, retryAfter: null, outcomeUnknown: false }, overview: null, session: null, receipt: null, review: { status: "idle" } });
    this.dispose();
  }

  /** The screen closed: release the editor (best effort) so another device can claim at once. Keeps the journal. */
  dispose() {
    if (this.disposed) return;
    this.overviewRequest.cancel();
    this.reviewRequest.cancel();
    const session = this.state.session;
    if (session && this.call.scope.isActive) void session.leave();
    session?.dispose();
    this.endAnswering();
    this.stopSession?.();
    this.stopSession = null;
    this.deps.call.scope.signal.removeEventListener("abort", this.onScopeEnd);
    this.disposed = true;
    this.listeners.clear();
  }
}
