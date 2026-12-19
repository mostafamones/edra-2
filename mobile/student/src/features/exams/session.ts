import {
  examFailure, isRetryable, type ExamAnswering, type ExamAttemptState, type ExamBrief, type ExamCall, type ExamCommand,
  type ExamDepartureOutcome, type ExamFailure, type ExamImagesOutcome, type ExamPart, type ExamQuestion, type ExamsService,
  type CommandReply, type ExamTerminal,
} from "../../api/exams.ts";
import type { DepartureContext } from "./departures.ts";
import { DepartureEpisodes } from "./departures.ts";
import {
  acknowledge, createDrafts, current, drop, edit, EMPTY, isAnswered, nextCommand, pendingCount, reconcile, reject, resolve,
  type Answer, type Drafts,
} from "./drafts.ts";
import { journalKey, JOURNAL_SCHEMA, purgeJournals, readJournal, type JournalEntry, type JournalStore } from "./journal.ts";

/**
 * One answering session for an acknowledged attempt and editor claim (docs/exams.md#answering). It owns the
 * save queue, recovery journal, heartbeat, server-clock deadline, departures and submission; React renders
 * snapshots. A port of the web AnsweringController with the same rules:
 *
 * - One command in flight. Retries of an uncertain outcome resend the same key, version and body, after
 *   backoff and Retry-After. Only server acknowledgments make answers saved.
 * - Ownership: every command carries the claim token and generation. A lost lease is reclaimed only when no
 *   other live editor exists; otherwise the session blocks without a takeover and keeps rechecking.
 * - Time: the cutoff and server time come from the server; a monotonic clock interpolates between responses.
 *   Reaching the cutoff freezes editing until the server reports the outcome. No extra time is ever shown.
 * - Departures: one episode at a time, stored before delivery and redelivered with the same event id. A
 *   warning pauses editing until `continueAfterDeparture()`; the third departure finalizes.
 * - Finalization (any reason) is terminal: pending local data is removed and nothing reopens.
 * - Authority loss (sign-out, removal, suspension, ineligibility) drops the question material at once.
 */

/** Exam file uploads (separate integration). Submit waits for `flush()` to settle before sending submit. */
export type ExamAttachmentsPort = Readonly<{
  pendingCount(): number;
  /** Resolves true when every attachment is accepted; false keeps the submission waiting (retry later). */
  flush(): Promise<boolean>;
}>;

export type SessionDeps = {
  service: ExamsService;
  call: ExamCall;
  journal: JournalStore | null;
  token: string;
  generation: number;
  heartbeatSeconds: number;
  /** Each newly claimed token (stored securely for restart recovery). */
  onToken: (token: string) => void;
  /** Monotonic milliseconds. */
  now: () => number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  /** Exempts app-initiated presentations from departure detection. */
  beginPresentation?: () => () => void;
  attachments?: ExamAttachmentsPort;
};

export type SessionPhase = "loading" | "ready" | "submitting" | "expired" | "blocked" | "finished";
export type BlockReason = "busy" | "signed_out" | "not_eligible" | "error";
export type QuestionState = "answered" | "unanswered" | "excluded" | "pending" | "conflict";

export type DepartureState = Readonly<{
  /** Editing is paused for a departure (pending delivery or waiting for explicit return). */
  paused: boolean;
  /** Recorded on this device, not yet acknowledged by the server. */
  pending: boolean;
  /** Server-acknowledged departures in this attempt. */
  count: number;
  lastOutcome: "warned" | "kicked" | null;
  message: string | null;
}>;

export type SessionSnapshot = Readonly<{
  phase: SessionPhase;
  block: Readonly<{ reason: BlockReason; message: string }> | null;
  title: string;
  instructions: string;
  parts: readonly ExamPart[];
  /** Every question in exam order, excluded ones included (they keep their numbers). */
  questions: readonly ExamQuestion[];
  excluded: ReadonlySet<string>;
  attempt: ExamAttemptState | null;
  drafts: Drafts;
  currentId: string | null;
  /** The last question visited in each part. */
  lastByPart: Readonly<Record<string, string>>;
  /** Flagged for review on this device only. */
  flagged: ReadonlySet<string>;
  network: "online" | "offline";
  /** A save request is on its way. */
  saving: boolean;
  /** Pending answers are written to this device. */
  stored: boolean;
  journal: "ok" | "unavailable";
  submitStage: "saving" | "sending" | "waiting" | null;
  notice: string | null;
  editBlock: string | null;
  terminal: ExamTerminal | null;
  departure: DepartureState;
}>;

type Patch = { -readonly [K in keyof SessionSnapshot]?: SessionSnapshot[K] };

type Result<T> = ({ ok: true } & T) | ({ ok: false } & ExamFailure);

const BACKOFF = [1000, 2000, 4000, 8000, 15000];
const TEXT_DEBOUNCE = 500;
const BUSY_POLL = 10_000;
const EXPIRED_POLL = 3000;
const PAUSE_PENDING = "Departure pending";
const PAUSE_RETURN = "Continue to resume the exam";

const BLOCKING: Partial<Record<ExamFailure["code"], BlockReason>> = {
  forbidden: "signed_out",
  not_eligible: "not_eligible",
};

/** Failures that mean the account no longer has authority over this attempt: drop the material. */
const REVOKING = new Set<ExamFailure["code"]>(["forbidden", "not_eligible", "student_link_unavailable", "year_unavailable", "not_found", "content_unavailable"]);

type Clock = { cutoff: number; server: number; mono: number };
type Waiter = (outcome: ExamDepartureOutcome | null) => void;

const NO_DEPARTURE: DepartureState = { paused: false, pending: false, count: 0, lastOutcome: null, message: null };

export class ExamSession {
  private deps: SessionDeps;
  private state: SessionSnapshot;
  private listeners = new Set<() => void>();
  private token: string;
  private generation: number;
  private accountId: string | null = null;
  private submission: JournalEntry["submission"] = null;
  private departure: JournalEntry["departure"] = null;
  private episodes = new DepartureEpisodes();
  private delivering: Promise<boolean> | null = null;
  private departureWaiters = new Map<string, Waiter[]>();
  private clock: Clock | null = null;
  private timers = new Map<string, unknown>();
  private failures = 0;
  private knownRejections = 0;
  private pumping = false;
  private pumpAgain = false;
  private reclaiming: Promise<boolean> | null = null;
  private writes: Promise<void> = Promise.resolve();
  private writeQueued = false;
  private disposed = false;
  private lastQuestionId: string | null = null;
  private appliedDepartures = new Set<string>();

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.token = deps.token;
    this.generation = deps.generation;
    this.state = {
      phase: "loading", block: null, title: "", instructions: "", parts: [], questions: [], excluded: new Set(), attempt: null,
      drafts: createDrafts({}, 0), currentId: null, lastByPart: {}, flagged: new Set(), network: "online", saving: false, stored: true,
      journal: deps.journal ? "ok" : "unavailable", submitStage: null, notice: null, editBlock: null, terminal: null, departure: NO_DEPARTURE,
    };
  }

  // -------------------------------------------------------------------------------------------
  // Store.

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(patch: Patch) {
    let next = { ...this.state, ...patch };
    if (next.currentId && next.currentId !== this.state.currentId) {
      this.lastQuestionId = next.currentId;
      const partId = next.questions.find((question) => question.id === next.currentId)?.partId;
      if (partId) next = { ...next, lastByPart: { ...next.lastByPart, [partId]: next.currentId } };
    }
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }

  private setDeparture(patch: Partial<DepartureState>) {
    this.set({ departure: { ...this.state.departure, ...patch } });
  }

  /** Milliseconds left by the server clock, or null before the first server response. */
  remaining(): number | null {
    if (!this.clock) return null;
    return this.clock.cutoff - (this.clock.server + (this.deps.now() - this.clock.mono));
  }

  get attemptId() {
    return this.state.attempt?.id ?? null;
  }

  get editable() {
    return !this.disposed && this.state.phase === "ready" && this.state.editBlock === null;
  }

  /**
   * The current editor claim for a related write (exam file uploads). Read it per request: it changes after a
   * reclaim and is null unless the attempt is editable or a confirmed submission is still flushing attachments
   * (before submit is sent). Never persist it.
   */
  credential() {
    // A confirmed submission keeps the claim usable while it flushes attachments, until submit is sent.
    const flushing = !this.disposed && this.state.phase === "submitting" && this.state.submitStage !== "sending";
    if (!this.editable && !flushing) return null;
    const { scope, academyId, examId } = this.deps.call;
    return { scope, academyId, examId, token: this.token, generation: this.generation };
  }

  /** Runs an app-initiated presentation (picker, camera, scanner) without it counting as a departure. */
  async exempt<T>(run: () => Promise<T>): Promise<T> {
    const end = this.deps.beginPresentation?.() ?? (() => {});
    try {
      return await run();
    } finally {
      end();
    }
  }

  // -------------------------------------------------------------------------------------------
  // Transport.

  private async send<C extends ExamCommand>(command: C): Promise<Result<CommandReply<C>>> {
    try {
      const reply = await this.deps.service.command(this.deps.call, command);
      return { ok: true, ...(reply as object) } as Result<CommandReply<C>>;
    } catch (error) {
      return { ok: false, ...examFailure(error) };
    }
  }

  private read = () => this.send({ operation: "read", token: this.token });

  /** Short-lived URLs for question images of this attempt (editor token). Cache until `expiresAt`. */
  async images(imageIds: readonly string[]): Promise<ExamImagesOutcome | null> {
    if (this.disposed || imageIds.length === 0 || (this.state.phase !== "ready" && this.state.phase !== "submitting")) return null;
    try {
      const outcome = await this.deps.service.images(this.deps.call, this.token, imageIds.slice(0, 20));
      if (outcome.kind !== "urls") void this.resync();
      return this.disposed ? null : outcome;
    } catch {
      return null;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Lifecycle.

  async start() {
    const result = await this.read();
    if (this.ended()) return;
    if (!result.ok) {
      if (this.retryable(result)) { this.retryLater("start", () => void this.start(), result); return; }
      this.failWith(result);
      return;
    }
    this.failures = 0;
    if (result.kind === "finalized") { await this.finish(result.state); return; }
    if (result.kind === "editor_lost") {
      if (await this.reclaim()) void this.start();
      return;
    }
    await this.load(result.state);
  }

  private async load(doc: ExamAnswering) {
    this.accountId = doc.accountId;
    const questions = doc.parts.flatMap((part) => part.questions);
    const excluded = new Set([...doc.excludedQuestionIds, ...questions.filter((question) => question.excluded).map((question) => question.id)]);
    let drafts = createDrafts({ ...doc.answers }, doc.attempt.answersVersion);
    let journal = this.state.journal;
    let notice: string | null = null;
    if (this.deps.journal) {
      try {
        await purgeJournals(this.deps.journal, doc.accountId);
        const { entry, discarded } = await readJournal(this.deps.journal, doc.accountId, doc.attempt.id);
        if (discarded) notice = "Some answers saved on this device couldn’t be recovered.";
        if (entry) {
          drafts = { ...drafts, drafts: entry.drafts, seq: entry.seq, inflight: entry.inflight };
          this.submission = entry.submission;
          this.departure ??= entry.departure;
        }
      } catch {
        journal = "unavailable";
      }
    }
    // Without an uncertain command, recovered drafts are checked against the acknowledged answers now.
    if (!drafts.inflight) drafts = reconcile(drafts, { ...doc.answers }, doc.attempt.answersVersion);
    drafts = drop(drafts, excluded);
    this.observe(doc.serverNow, doc.attempt);
    const ordered = [...doc.departures].sort((a, b) => b.ordinal - a.ordinal);
    const latest = ordered[0];
    this.lastQuestionId ??= latest?.questionId ?? null;
    const eligible = questions.filter((question) => !excluded.has(question.id));
    let first: string | null = eligible[0]?.id ?? null;
    if (latest?.outcome === "warned") {
      if (latest.nextQuestionId === null) first = null;
      else if (eligible.some((question) => question.id === latest.nextQuestionId)) first = latest.nextQuestionId;
      else {
        const position = questions.findIndex((question) => question.id === latest.nextQuestionId);
        first = questions.slice(position + 1).find((question) => !excluded.has(question.id))?.id
          ?? questions.slice(0, position).reverse().find((question) => !excluded.has(question.id))?.id ?? null;
      }
    }
    if (this.ended()) return;
    const departure = this.departure;
    if (departure) this.episodes.restore(departure, false);
    this.set({
      phase: this.submission ? "submitting" : "ready", submitStage: this.submission ? "saving" : null,
      title: doc.title, instructions: doc.instructions, parts: doc.parts, questions, excluded, attempt: doc.attempt, drafts,
      currentId: this.state.currentId && !excluded.has(this.state.currentId) ? this.state.currentId : first,
      journal, notice, editBlock: departure ? PAUSE_PENDING : this.state.editBlock,
      departure: { ...this.state.departure, count: doc.attempt.departureCount, pending: departure !== null, paused: departure !== null || this.state.departure.paused,
        lastOutcome: this.state.departure.lastOutcome ?? (latest ? latest.outcome : null) },
    });
    await this.persist();
    this.scheduleHeartbeat();
    this.scheduleDeadline();
    void this.pump();
  }

  /** Leaving without finishing: end the lease so this or another device can claim again at once. */
  async leave() {
    if (this.state.phase === "finished" || this.state.block?.reason === "busy") return;
    try { await this.deps.service.command(this.deps.call, { operation: "release", token: this.token }); } catch { /* The lease expires anyway. */ }
  }

  /** The account's authority ended (sign-out, account change): drop the material and stop. */
  revoke(message = "Sign in again to continue.") {
    if (this.disposed) return;
    this.set({ phase: "blocked", parts: [], questions: [], drafts: createDrafts({}, 0), currentId: null, block: { reason: "signed_out", message } });
    this.dispose();
  }

  dispose() {
    this.disposed = true;
    this.episodes.finish();
    for (const handle of this.timers.values()) this.deps.clearTimer(handle);
    this.timers.clear();
    for (const [eventId] of this.departureWaiters) this.resolveWaiters(eventId, null);
    this.listeners.clear();
  }

  /** The app is active again or the connection came back: check in with the server now. */
  resync() {
    if (this.ended()) return;
    this.clearTimer("retry");
    this.failures = 0;
    if (this.state.phase === "blocked" && this.state.block?.reason === "busy") { void this.reclaim().then((ok) => { if (ok) void this.resume(); }); return; }
    void this.heartbeat();
    void this.pump();
  }

  private timer(name: string, run: () => void, ms: number) {
    this.clearTimer(name);
    if (this.ended()) return;
    this.timers.set(name, this.deps.setTimer(() => { this.timers.delete(name); if (!this.disposed) run(); }, Math.max(0, ms)));
  }

  private clearTimer(name: string) {
    if (!this.timers.has(name)) return;
    this.deps.clearTimer(this.timers.get(name));
    this.timers.delete(name);
  }

  // -------------------------------------------------------------------------------------------
  // Answers and navigation.

  answerable(questionId: string) {
    return this.state.questions.some((question) => question.id === questionId) && !this.state.excluded.has(questionId);
  }

  /** What the student sees for a question: their pending edit, else the acknowledged answer. */
  answer(questionId: string): Answer {
    return current(this.state.drafts, questionId);
  }

  questionState(questionId: string): QuestionState {
    if (this.state.excluded.has(questionId)) return "excluded";
    if (questionId in this.state.drafts.conflicts) return "conflict";
    if (questionId in this.state.drafts.drafts) return "pending";
    return isAnswered(this.state.drafts.saved[questionId]) ? "answered" : "unanswered";
  }

  setAnswer(questionId: string, value: Answer) {
    if (!this.editable || !this.answerable(questionId)) return;
    const question = this.state.questions.find((entry) => entry.id === questionId);
    const normalized: Answer = question?.kind === "written_work" ? { choiceId: null, text: value.text } : { choiceId: value.choiceId, text: null };
    this.set({ drafts: edit(this.state.drafts, questionId, normalized), stored: false, notice: null });
    void this.persist();
    // Choices save promptly; typing waits for a pause. Never advances on a choice.
    this.timer("flush", () => void this.pump(), question?.kind === "written_work" ? TEXT_DEBOUNCE : 0);
  }

  clearAnswer(questionId: string) {
    this.setAnswer(questionId, EMPTY);
  }

  resolveConflict(questionId: string, choice: "mine" | "saved") {
    if (!this.editable) return;
    this.set({ drafts: resolve(this.state.drafts, questionId, choice) });
    void this.persist();
    void this.pump();
  }

  toggleFlag(questionId: string) {
    if (!this.answerable(questionId) || this.state.phase === "finished") return;
    const flagged = new Set(this.state.flagged);
    if (!flagged.delete(questionId)) flagged.add(questionId);
    this.set({ flagged });
  }

  private navigable() {
    return this.state.questions.filter((question) => !this.state.excluded.has(question.id));
  }

  /** Earlier questions stay revisitable; navigation is allowed while the timer runs but not while paused. */
  goTo(questionId: string) {
    if (!this.editable || !this.answerable(questionId)) return;
    this.set({ currentId: questionId });
    // Navigation flushes pending text without waiting for the network.
    this.clearTimer("flush");
    void this.pump();
  }

  step(delta: 1 | -1) {
    const list = this.navigable();
    const index = list.findIndex((question) => question.id === this.state.currentId);
    const target = list[index + delta];
    if (target) this.goTo(target.id);
  }

  setEditBlock(reason: string | null) {
    this.set({ editBlock: reason });
  }

  // -------------------------------------------------------------------------------------------
  // Server state.

  private observe(serverNow: string, attempt: ExamAttemptState) {
    const server = Date.parse(serverNow);
    const cutoff = Date.parse(attempt.cutoffAt);
    if (Number.isFinite(server) && Number.isFinite(cutoff)) {
      // A reordered acknowledgment cannot move the clock or the original cutoff backwards.
      if (this.clock && server <= this.clock.server) return;
      this.clock = { cutoff: Math.min(this.clock?.cutoff ?? cutoff, cutoff), server, mono: this.deps.now() };
    }
  }

  private applyBrief(brief: ExamBrief) {
    this.observe(brief.serverNow, brief.attempt);
    const excluded = new Set([...this.state.excluded, ...brief.excludedQuestionIds]);
    const added = brief.excludedQuestionIds.filter((id) => !this.state.excluded.has(id));
    const patch: Patch = { attempt: brief.attempt };
    if (added.length > 0) {
      patch.excluded = excluded;
      patch.drafts = drop(this.state.drafts, added);
      if (this.state.currentId && excluded.has(this.state.currentId)) patch.currentId = this.replacementFor(this.state.currentId, excluded);
    }
    this.set(patch);
    this.scheduleDeadline();
  }

  /** The next answerable question after an excluded one, else the previous one. */
  private replacementFor(questionId: string, excluded: ReadonlySet<string>) {
    const index = this.state.questions.findIndex((question) => question.id === questionId);
    const after = this.state.questions.slice(index + 1).find((question) => !excluded.has(question.id));
    const before = this.state.questions.slice(0, index).reverse().find((question) => !excluded.has(question.id));
    return after?.id ?? before?.id ?? null;
  }

  /** A full read: fresh exclusions and acknowledged answers, reconciled against pending drafts. */
  private async refresh(): Promise<boolean> {
    const result = await this.read();
    if (this.ended()) return false;
    if (!result.ok) { this.handleFailure(result, () => void this.pump()); return false; }
    if (result.kind === "finalized") { await this.finish(result.state); return false; }
    if (result.kind === "editor_lost") return (await this.reclaim()) && this.refresh();
    const doc = result.state;
    this.applyBrief({ serverNow: doc.serverNow, attempt: doc.attempt, excludedQuestionIds: doc.excludedQuestionIds });
    let drafts = this.state.drafts;
    if (!drafts.inflight) drafts = reconcile(drafts, { ...doc.answers }, doc.attempt.answersVersion);
    this.set({ drafts: drop(drafts, this.state.excluded) });
    await this.persist();
    return true;
  }

  private scheduleHeartbeat() {
    this.timer("heartbeat", () => void this.heartbeat(), this.deps.heartbeatSeconds * 1000);
  }

  private async heartbeat() {
    if (this.disposed || this.state.phase === "finished" || this.state.phase === "loading") return;
    if (this.state.phase === "blocked" && this.state.block?.reason !== "busy") return;
    this.scheduleHeartbeat();
    if (this.state.phase === "blocked") return;
    const result = await this.send({ operation: "renew", token: this.token });
    if (this.ended()) return;
    if (!result.ok) {
      if (this.retryable(result)) this.set({ network: "offline" });
      else if (result.code !== "cancelled") this.failWith(result);
      return;
    }
    this.set({ network: "online" });
    if (result.kind === "finalized") { await this.finish(result.state); return; }
    if (result.kind === "editor_lost") {
      if (await this.reclaim()) void this.pump();
      return;
    }
    this.applyBrief(result.state);
    if (this.state.phase === "expired") this.leaveExpired();
  }

  private scheduleDeadline() {
    const remaining = this.remaining();
    if (remaining === null || this.state.phase === "finished") return;
    if (remaining <= 0) { if (this.state.phase !== "expired") this.expire(); return; }
    this.timer("deadline", () => this.expire(), remaining + 50);
  }

  /** The server clock says time is up: freeze editing and let the server settle the attempt. */
  private expire() {
    const remaining = this.remaining();
    if (remaining !== null && remaining > 0) { this.scheduleDeadline(); return; }
    if (this.state.phase === "finished" || this.state.phase === "blocked") return;
    this.clearTimer("flush");
    if (this.state.phase !== "expired") this.set({ phase: "expired" });
    void this.heartbeat();
    this.timer("expired", () => this.expire(), EXPIRED_POLL);
  }

  private leaveExpired() {
    const remaining = this.remaining();
    if (remaining !== null && remaining > 0) {
      this.clearTimer("expired");
      this.set({ phase: this.submission ? "submitting" : "ready" });
      this.scheduleDeadline();
      void this.pump();
    }
  }

  // -------------------------------------------------------------------------------------------
  // Ownership.

  /** Claims again with the current token: a fresh generation if no live editor exists, busy otherwise. */
  private reclaim(): Promise<boolean> {
    // Never replace the generation an undelivered departure needs.
    if (this.departure) { void this.deliverPendingDeparture(); return Promise.resolve(false); }
    if (this.reclaiming) return this.reclaiming;
    this.reclaiming = (async () => {
      const result = await this.send({ operation: "claim", token: this.token });
      if (this.ended()) return false;
      if (!result.ok) {
        if (this.retryable(result)) {
          this.retryLater("reclaim", () => void this.reclaim().then((ok) => { if (ok) { if (!this.state.attempt) void this.start(); else void this.resume(true); } }), result);
        } else if (result.code !== "cancelled") this.failWith(result);
        return false;
      }
      if (result.kind === "finalized") { await this.finish(result.state); return false; }
      if (result.kind === "busy") {
        this.set({ phase: "blocked", block: { reason: "busy", message: "This exam is open on another device." } });
        this.timer("reclaim", () => void this.reclaim().then((ok) => { if (ok) void this.resume(); }), Math.max(BUSY_POLL, result.retryAfter * 1000));
        return false;
      }
      this.token = result.token;
      this.generation = result.generation;
      this.deps.onToken(result.token);
      return true;
    })().finally(() => { this.reclaiming = null; });
    return this.reclaiming;
  }

  /** Back from a busy block or a failed reclaim: reconcile with whatever the other editor saved, then continue. */
  private async resume(force = false) {
    if (this.state.phase !== "blocked" && !force) return;
    if (!this.state.attempt) {
      this.set({ phase: "loading", block: null });
      void this.start();
      return;
    }
    if (this.state.phase === "blocked") this.set({ phase: this.submission ? "submitting" : "ready", block: null });
    await this.refresh();
    this.scheduleHeartbeat();
    this.scheduleDeadline();
    void this.pump();
  }

  // -------------------------------------------------------------------------------------------
  // The queue: departure delivery, then saves, then the final submission.

  private async pump(): Promise<void> {
    if (this.pumping) { this.pumpAgain = true; return; }
    this.pumping = true;
    try {
      while (!this.disposed && this.active() && !this.timers.has("retry") && !this.reclaiming) {
        if (this.departure) { if (!(await this.deliverPendingDeparture())) break; continue; }
        if (this.state.phase === "expired") break;
        if (this.state.drafts.inflight) { if (!(await this.sendSave())) break; continue; }
        const next = nextCommand(this.state.drafts, this.state.questions, (id) => this.answerable(id), this.deps.service.newId(), this.generation);
        if (next) {
          // The command is stored before it is sent, so a restart retries it unchanged.
          this.set({ drafts: next.model });
          await this.persist();
          continue;
        }
        if (this.state.phase === "submitting") await this.sendSubmit();
        break;
      }
    } finally {
      this.pumping = false;
      if (this.pumpAgain) { this.pumpAgain = false; void this.pump(); }
    }
  }

  private ended() { return this.disposed || this.state.phase === "finished"; }

  private active() {
    return this.state.phase === "ready" || this.state.phase === "submitting" || this.state.phase === "expired";
  }

  private async sendSave(): Promise<boolean> {
    const command = this.state.drafts.inflight!;
    this.set({ saving: true });
    const result = await this.send({
      operation: "save", token: this.token, generation: command.generation, expectedVersion: command.expectedVersion, key: command.key, answers: command.answers,
    });
    if (this.ended()) return false;
    this.set({ saving: false });
    if (!result.ok) {
      if (result.code === "question_excluded" || result.code === "unknown_question" || result.code === "idempotency_conflict") {
        // Definitively not accepted: reload the exam's current shape and answers, then rebuild.
        this.set({ drafts: reject(this.state.drafts), notice: result.message });
        if (++this.knownRejections > 2) { this.failWith(result); return false; }
        return this.refresh();
      }
      this.handleFailure(result, () => void this.pump());
      return false;
    }
    this.failures = 0;
    this.set({ network: "online" });
    switch (result.kind) {
      case "saved":
        this.knownRejections = 0;
        this.set({ drafts: { ...acknowledge(this.state.drafts, result.answersVersion), version: result.state.attempt.answersVersion } });
        this.applyBrief(result.state);
        await this.persist();
        // An old receipt can acknowledge only its own patch. Read the newer answers separately.
        if (result.state.attempt.answersVersion > result.answersVersion) return this.refresh();
        return true;
      case "conflict":
        this.set({ drafts: reject(this.state.drafts) });
        return this.refresh();
      case "finalized":
        await this.finish(result.state);
        return false;
      case "editor_lost":
        if (result.acknowledgedVersion !== null) this.set({ drafts: acknowledge(this.state.drafts, result.acknowledgedVersion) });
        this.set({ drafts: reject(this.state.drafts) });
        await this.persist();
        if (!(await this.afterLost(result.reason))) return false;
        return this.refresh();
    }
  }

  private async afterLost(reason: "expired" | "replaced") {
    if (!(await this.reclaim())) return false;
    // Another editor may have saved meanwhile: reconcile before building new commands.
    if (reason === "replaced" && !this.state.drafts.inflight) return this.refresh();
    return true;
  }

  /** Confirmed once in the UI: freeze answers, flush them, then submit what the server acknowledged. */
  confirmSubmit() {
    if (!this.editable || Object.keys(this.state.drafts.conflicts).length > 0) return;
    this.clearTimer("flush");
    this.submission = { key: null, expectedVersion: null, generation: this.generation };
    this.set({ phase: "submitting", submitStage: "saving", notice: null });
    void this.persist();
    void this.pump();
  }

  private async sendSubmit() {
    if (Object.keys(this.state.drafts.conflicts).length > 0) {
      // Reconciliation found answers changed elsewhere: back to the exam to review them.
      this.submission = null;
      this.set({ phase: "ready", submitStage: null, notice: "Some answers changed on another device. Review them and submit again." });
      await this.persist();
      return;
    }
    const attachments = this.deps.attachments;
    if (attachments && attachments.pendingCount() > 0) {
      const flushed = await attachments.flush().catch(() => false);
      if (this.ended()) return;
      if (!flushed) {
        this.submission = null;
        this.set({ phase: "ready", submitStage: null, notice: "Finish or remove the files still uploading, then submit again." });
        await this.persist();
        return;
      }
    }
    if (!this.submission?.key) {
      this.submission = { key: this.deps.service.newId(), expectedVersion: this.state.drafts.version, generation: this.generation };
      await this.persist();
    }
    const { key, expectedVersion, generation } = this.submission as { key: string; expectedVersion: number; generation: number };
    this.set({ submitStage: "sending" });
    const result = await this.send({ operation: "submit", token: this.token, generation, expectedVersion, key });
    if (this.ended()) return;
    if (!result.ok) {
      if (result.code === "uploads_pending") {
        // Definitive and not retried: the student finishes or removes the pending files, then submits again.
        this.submission = null;
        this.set({ phase: "ready", submitStage: null, notice: result.message });
        await this.persist();
        return;
      }
      this.set({ submitStage: "waiting" });
      this.handleFailure(result, () => void this.pump());
      return;
    }
    this.failures = 0;
    if (result.kind === "conflict") {
      // Not accepted: the acknowledged version moved. Reconcile and try again with a new key.
      this.submission = { key: null, expectedVersion: null, generation: this.generation };
      this.set({ submitStage: "saving" });
      if (await this.refresh()) void this.pump();
      return;
    }
    if (result.kind === "editor_lost") {
      if (await this.afterLost(result.reason)) {
        this.submission = { key: null, expectedVersion: null, generation: this.generation };
        await this.refresh();
        void this.pump();
      }
      return;
    }
    await this.finish(result.state);
  }

  // -------------------------------------------------------------------------------------------
  // Departures (departures.ts classifies; this delivers with the editor claim and applies the outcome).

  /** Whether a lifecycle absence starting now may count: an editable attempt with no open episode. */
  get departureArmed() {
    return !this.disposed && this.state.phase === "ready" && !this.episodes.episode && !this.departure;
  }

  /** The question on screen, for the departure context captured when the absence starts. */
  get departureQuestion() {
    return this.state.currentId ?? this.lastQuestionId;
  }

  /**
   * Records one classified departure from `questionId`. The event is journaled first, retried with the same id
   * until acknowledged, and redelivered after a restart. Editing pauses until `continueAfterDeparture()`.
   */
  recordDeparture(questionId: string | null): Promise<ExamDepartureOutcome | null> {
    if (this.ended()) return Promise.resolve(null);
    const event = this.episodes.signal(() => ({ eventId: this.deps.service.newId(), questionId, generation: this.generation }));
    if (!event) return Promise.resolve(null);
    this.departure = event;
    const promise = new Promise<ExamDepartureOutcome | null>((done) => {
      this.departureWaiters.set(event.eventId, [...(this.departureWaiters.get(event.eventId) ?? []), done]);
    });
    this.clearTimer("flush");
    this.set({ editBlock: PAUSE_PENDING, departure: { ...this.state.departure, paused: true, pending: true, message: null } });
    if (this.state.phase !== "loading") void this.persist().then(() => this.deliverPendingDeparture());
    return promise;
  }

  /** Explicit return after a warning. Does nothing while the departure is still unacknowledged. */
  continueAfterDeparture() {
    if (!this.episodes.continue()) return false;
    this.set({ editBlock: null, departure: { ...this.state.departure, paused: false, message: null } });
    void this.pump();
    return true;
  }

  private resolveWaiters(eventId: string, outcome: ExamDepartureOutcome | null) {
    for (const done of this.departureWaiters.get(eventId) ?? []) done(outcome);
    this.departureWaiters.delete(eventId);
  }

  private settleDeparture(eventId: string, outcome: ExamDepartureOutcome | null) {
    this.departure = null;
    this.episodes.acknowledge(eventId);
    this.resolveWaiters(eventId, outcome);
  }

  private deliverPendingDeparture(): Promise<boolean> {
    if (!this.departure || this.ended()) return Promise.resolve(false);
    if (this.delivering) return this.delivering;
    const eventId = this.departure.eventId;
    this.delivering = this.deliverDeparture().finally(() => {
      this.delivering = null;
      // The next episode may be recorded while this waiter resolves: deliver it now.
      if (this.departure && this.departure.eventId !== eventId) void this.deliverPendingDeparture();
    });
    return this.delivering;
  }

  private async deliverDeparture(): Promise<boolean> {
    const { eventId, questionId, generation } = this.departure as DepartureContext;
    const result = await this.send({ operation: "departure", token: this.token, generation, eventId, questionId });
    if (this.ended()) return false;
    if (!result.ok) {
      if (result.code === "unknown_question") {
        // Nothing recorded for an unknown question context: release the pause rather than guess.
        this.settleDeparture(eventId, null);
        this.episodes.continue();
        this.set({ editBlock: null, departure: { ...this.state.departure, paused: false, pending: false } });
        await this.persist();
        return true;
      }
      if (this.retryable(result)) this.retryLater("departure-retry", () => void this.deliverPendingDeparture(), result);
      else if (result.code !== "cancelled") this.failWith(result);
      return false;
    }
    this.failures = 0;
    if (result.kind === "editor_lost") {
      // The claim that saw the departure is gone; the server could not attribute it. Let the student continue.
      this.settleDeparture(eventId, result);
      this.set({ editBlock: PAUSE_RETURN, departure: { ...this.state.departure, pending: false, message: "A pending departure could not be authorized." } });
      await this.persist();
      return this.afterLost(result.reason);
    }
    if (result.kind === "kicked" || result.kind === "finalized") {
      this.settleDeparture(eventId, result);
      this.setDeparture({ pending: false, paused: false, count: result.state.attempt.departureCount, lastOutcome: result.kind === "kicked" ? "kicked" : this.state.departure.lastOutcome });
      await this.finish(result.state);
      return false;
    }
    this.applyBrief(result.state);
    const next = result.departure?.nextQuestionId;
    if (result.departure && !this.appliedDepartures.has(eventId)) {
      this.appliedDepartures.add(eventId);
      // Advance to the next eligible question the server chose; earlier questions stay revisitable.
      this.set({ currentId: next && this.answerable(next) ? next : this.state.currentId });
    }
    this.settleDeparture(eventId, result);
    this.set({ editBlock: PAUSE_RETURN, departure: { ...this.state.departure, pending: false, paused: true, count: result.state.attempt.departureCount, lastOutcome: "warned" } });
    await this.persist();
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Failures.

  private retryable(failure: ExamFailure) {
    return isRetryable(failure);
  }

  private retryLater(name: string, run: () => void, failure: ExamFailure) {
    const delay = Math.max(BACKOFF[Math.min(this.failures, BACKOFF.length - 1)]!, (failure.retryAfter ?? 0) * 1000);
    this.failures += 1;
    if (failure.code === "unavailable") this.set({ network: "offline" });
    this.timer(name, run, delay);
  }

  /** Unknown outcomes retry the same operation later; definitive refusals stop the session. */
  private handleFailure(failure: ExamFailure, retry: () => void) {
    if (failure.code === "cancelled") return;
    if (this.retryable(failure)) { this.retryLater("retry", retry, failure); return; }
    this.failWith(failure);
  }

  private failWith(failure: ExamFailure) {
    if (failure.code === "cancelled" || this.disposed) return;
    const reason = BLOCKING[failure.code] ?? "error";
    const patch: Patch = { phase: "blocked", block: { reason, message: failure.message }, saving: false };
    // Lost authority: the question material leaves memory now. Pending answers stay in the journal, scoped to
    // this account and attempt, and are rechecked against the server before any recovery.
    if (REVOKING.has(failure.code)) Object.assign(patch, { parts: [], questions: [], currentId: null });
    for (const handle of this.timers.values()) this.deps.clearTimer(handle);
    this.timers.clear();
    this.set(patch);
  }

  // -------------------------------------------------------------------------------------------
  // Persistence and the end.

  private entry(): JournalEntry | null {
    const attempt = this.state.attempt;
    if (!this.accountId || !attempt) return null;
    const { drafts, seq, inflight } = this.state.drafts;
    if (Object.keys(drafts).length === 0 && !inflight && !this.submission && !this.departure) return null;
    return {
      schema: JOURNAL_SCHEMA, accountId: this.accountId, attemptId: attempt.id, examId: this.deps.call.examId, drafts, seq, inflight,
      submission: this.submission, departure: this.departure, updatedAt: Date.now(),
    };
  }

  /** Queues a write of the latest pending state; writes run one at a time. Nothing pending: the entry is removed. */
  private persist(): Promise<void> {
    if (this.state.stored) this.set({ stored: false });
    if (!this.writeQueued) {
      this.writeQueued = true;
      this.writes = this.writes.then(async () => {
        this.writeQueued = false;
        await this.write();
      });
    }
    return this.writes;
  }

  private async write() {
    const store = this.deps.journal;
    if (this.disposed || !store || !this.accountId || !this.state.attempt || this.state.phase === "finished") return;
    const key = journalKey(this.accountId, this.state.attempt.id);
    const entry = this.entry();
    try {
      if (entry) await store.put(key, entry);
      else await store.delete(key);
      if (this.state.journal !== "ok" || !this.state.stored) this.set({ journal: "ok", stored: !this.writeQueued });
    } catch {
      this.set({ journal: "unavailable", stored: false });
    }
  }

  private async finish(terminal: ExamTerminal) {
    if (this.state.phase === "finished") return;
    for (const handle of this.timers.values()) this.deps.clearTimer(handle);
    this.timers.clear();
    this.submission = null;
    const departure = this.departure;
    if (departure) this.settleDeparture(departure.eventId, null);
    this.episodes.finish();
    this.set({
      phase: "finished", parts: [], questions: [], drafts: createDrafts({}, 0), currentId: null, terminal, attempt: terminal.attempt, saving: false,
      submitStage: null, block: null, editBlock: null, departure: { ...this.state.departure, paused: false, pending: false, count: terminal.attempt.departureCount },
    });
    // Answers not accepted before finalization never count: drop this attempt's pending entry once any
    // write already under way has landed.
    void this.deps.service.command(this.deps.call, { operation: "release", token: this.token }).catch(() => {});
    await this.writes;
    const store = this.deps.journal;
    if (store) {
      try {
        await store.delete(journalKey(terminal.accountId, terminal.attempt.id));
      } catch { /* Storage unavailable: nothing was kept there. */ }
    }
  }

  pendingCount() {
    return pendingCount(this.state.drafts);
  }
}
