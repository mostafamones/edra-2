import { normalizeEgyptianPhone } from "../../auth/phone.ts";
import { SIGNUP_DELIVERY_GRACE_MS, parseTime } from "../../auth/registration.ts";
import type {
  LevelId,
  ParentCodeChallenge,
  ParentLink,
  ParentLinkStatus,
  ParentMethod,
  SetupFailure,
  SetupLevel,
  SetupResult,
  SetupService,
  SetupStatus,
  Stage,
} from "../../api/studentSetup.ts";
import { systemClock, type Clock } from "../../core/clock.ts";
import { Model } from "../../core/model.ts";
import type { AccountScope } from "../../core/scope.ts";
import { codeError as codeFormatError, codeInput } from "../registration/validation.ts";
import { SETUP_MESSAGES, setupFailureMessage } from "./messages.ts";

/**
 * - `loading`: reading setup status (after sign-in or restore).
 * - `failed`: the status couldn't be read; Try again.
 * - `blocked`: the account can't use the student app (a staff account); only sign-out remains.
 * - `parent`, `level`: the step the service asked for.
 * - `complete`: setup is done; `next` says whether the student still joins an academy (`join`) or already
 *   has one (`done`). Joining (`JoiningRoot`) continues from here.
 */
export type SetupPhase = "loading" | "failed" | "blocked" | "parent" | "level" | "complete";

/** The parent step: the number, then the WhatsApp link (shared with the parent) or the six-digit code. */
export type ParentStep = "phone" | "link" | "code";

/** The open link, as last reported. `waiting`: checking while active. `ended`: only a new link helps. */
export type LinkState = "waiting" | "ended";

export type SetupFocus = "phone" | "code" | "level" | null;

export type OpenLink = {
  id: string;
  phone: string;
  /** In memory only; `null` after an interruption (the service never returns a link again). */
  link: string | null;
  expiresAt: number | null;
  retryAt: number | null;
};

export type OpenCode = { id: string; phone: string; expiresAt: number | null };

export type StudentSetupDependencies = Readonly<{
  service: SetupService;
  scope: AccountScope;
  /** Opens the system share sheet for a validated parent link. */
  share: (link: string) => Promise<void>;
  clock?: Clock;
}>;

/** Link status checks while the parent step is in front and the app is active. */
export const PARENT_POLL_MS = 3000;
/** Consecutive failed checks before the screen says it can't reach Edra. */
const OFFLINE_AFTER = 2;

/** Levels grouped by stage, in the service's order. */
export function levelsByStage(levels: readonly SetupLevel[]): ReadonlyArray<Readonly<{ stage: Stage; levels: readonly SetupLevel[] }>> {
  const groups: { stage: Stage; levels: SetupLevel[] }[] = [];
  for (const level of levels) {
    const group = groups.find((entry) => entry.stage === level.stage);
    if (group) group.levels.push(level);
    else groups.push({ stage: level.stage, levels: [level] });
  }
  return groups;
}

/** `+201001234567` as `1001234567`, for editing next to the `+20` prefix. */
const national = (phone: string) => (phone.startsWith("+20") ? phone.slice(3) : phone);

/**
 * Global student setup for one signed-in account, routed only by the trusted `GET /api/v1/student/setup`.
 * Verified steps come back verified and are never asked again; the level is fixed once the service has it.
 * An interrupted parent challenge is restored from the service (a link's URL is never returned again, so a
 * lost link is replaced by a new one). Every request belongs to the account's scope: sign-out or an
 * account change cancels it and its answer is ignored. The flow never touches the pending invitation.
 */
export class StudentSetupFlow extends Model {
  phase: SetupPhase = "loading";
  status: SetupStatus | null = null;

  parentStep: ParentStep = "phone";
  parentPhone = "";
  phoneError: string | null = null;
  methods: readonly ParentMethod[] = [];
  link: OpenLink | null = null;
  linkState: LinkState = "waiting";
  codeChallenge: OpenCode | null = null;
  code = "";
  codeError: string | null = null;
  /** The code can't be used any more (expired, locked or used): send a new one. */
  codeEnded = false;
  /** Epoch milliseconds before which no new code may be sent. */
  resendAt: number | null = null;
  /** Link status checks are failing; the screen keeps waiting and says so. */
  offline = false;

  stage: Stage | null = null;
  levelId: LevelId | null = null;
  levelError: string | null = null;

  /** Step-level failure. */
  formError: string | null = null;
  /** Neutral confirmation, such as a resent code. */
  notice: string | null = null;
  busy = false;

  private readonly deps: StudentSetupDependencies;
  private readonly clock: Clock;
  private controller = new AbortController();
  private loadController: AbortController | null = null;
  private loading = false;
  private active = false;
  private started = false;
  private disposed = false;
  private checkingEpoch: number | null = null;
  private failures = 0;
  private timer: unknown = null;
  /** Bumped when the parent challenge changes; results for an older challenge are ignored. */
  private epoch = 0;
  /** Epoch milliseconds before which the server asked not to open another challenge. */
  private blockedUntil: number | null = null;
  private accountPhone: Promise<string | null> | null = null;

  constructor(deps: StudentSetupDependencies) {
    super();
    this.deps = deps;
    this.clock = deps.clock ?? systemClock;
  }

  /** Reads setup status once; later calls do nothing. */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    void this.load("initial");
  }

  /**
   * Whether the screen is in front and the app active. Returning checks a waiting link at once, and
   * re-reads setup so a step finished elsewhere (another device, the web portal) is not asked again.
   */
  setActive(active: boolean): void {
    if (this.active === active || this.disposed) return;
    this.active = active;
    if (!active) return this.cancelTimer();
    if (this.parentStep === "link" && this.phase === "parent" && this.linkState === "waiting") void this.check();
    else if ((this.phase === "parent" || this.phase === "level") && !this.busy) void this.load("refresh");
  }

  retry(): void {
    if (this.phase !== "failed" || this.loading) return;
    void this.load("initial");
  }

  // Parent number

  setParentPhone(value: string): void {
    this.parentPhone = value;
    this.phoneError = null;
    this.formError = null;
    this.changed();
  }

  get canUseLink(): boolean {
    return this.methods.includes("whatsapp_link");
  }

  get canUseCode(): boolean {
    return this.methods.includes("code");
  }

  /** Validates the number (an Egyptian mobile other than the login number), then opens a link or sends a code. */
  async submitPhone(method: ParentMethod): Promise<SetupFocus> {
    if (this.busy || this.phase !== "parent" || this.parentStep !== "phone" || !this.methods.includes(method)) return null;
    const phone = normalizeEgyptianPhone(this.parentPhone);
    this.formError = null;
    this.notice = null;
    this.phoneError = phone ? null : this.parentPhone.trim() ? SETUP_MESSAGES.phoneInvalid : SETUP_MESSAGES.phoneRequired;
    if (!phone) {
      this.changed();
      return "phone";
    }
    if (this.blockedUntil !== null && this.clock.now() < this.blockedUntil) {
      this.formError = SETUP_MESSAGES.cooldown;
      this.changed();
      return null;
    }
    const epoch = this.epoch;
    this.busy = true;
    this.changed();
    this.accountPhone ??= this.deps.service.accountPhone(this.call());
    const own = await this.accountPhone;
    if (epoch !== this.epoch) return null;
    if (own && own === phone) {
      this.busy = false;
      this.phoneError = SETUP_MESSAGES.samePhone;
      this.changed();
      return "phone";
    }
    return method === "whatsapp_link" ? this.openLink(phone) : this.sendCode(phone);
  }

  // WhatsApp link

  /** Shares the open link again. A lost link (after an interruption) is replaced by a new one instead. */
  async shareLink(): Promise<void> {
    const link = this.link?.link;
    if (!link || this.parentStep !== "link" || this.linkState !== "waiting") return;
    try {
      await this.deps.share(link);
    } catch {
      this.formError = SETUP_MESSAGES.shareFailed;
      this.changed();
    }
  }

  /** A new link for the same number once the old one ended or was lost. Waits for `retryAt`. */
  async newLink(): Promise<SetupFocus> {
    const current = this.link;
    if (this.busy || this.parentStep !== "link" || !current) return null;
    if (this.linkState === "waiting" && current.link) return null;
    if (current.retryAt !== null && this.clock.now() < current.retryAt) return null;
    return this.openLink(current.phone);
  }

  // Code

  setCode(value: string): void {
    this.code = codeInput(value);
    this.codeError = null;
    this.formError = null;
    this.changed();
  }

  async verifyCode(): Promise<SetupFocus> {
    const challenge = this.codeChallenge;
    if (this.busy || this.parentStep !== "code" || !challenge || this.codeEnded) return null;
    this.codeError = codeFormatError(this.code) ? SETUP_MESSAGES.codeRequired : null;
    this.formError = null;
    this.notice = null;
    if (this.codeError) {
      this.changed();
      return "code";
    }
    const epoch = this.epoch;
    this.busy = true;
    this.changed();
    const result = await this.deps.service.verifyParentCode(challenge.id, this.code, this.call());
    if (epoch !== this.epoch || this.ignored(result)) return null;
    this.busy = false;
    if (result.ok) {
      this.code = "";
      await this.load("after");
      return null;
    }
    const error = result.error;
    if (error === "incorrect_code") {
      this.code = "";
      this.codeError = SETUP_MESSAGES.incorrectCode;
      this.changed();
      return "code";
    }
    if (error === "code_ended") {
      this.code = "";
      this.codeEnded = true;
      this.formError = SETUP_MESSAGES.codeEnded;
      this.changed();
      return null;
    }
    return this.failed(error);
  }

  /** Sends a new code to the same number once `resendAt` has passed. */
  async resendCode(): Promise<SetupFocus> {
    const challenge = this.codeChallenge;
    if (this.busy || this.parentStep !== "code" || !challenge) return null;
    if (this.resendAt !== null && this.clock.now() < this.resendAt) return null;
    return this.sendCode(challenge.phone, true);
  }

  // Leaving a challenge

  /**
   * Withdraws the open link or code and returns to the number, keeping it for editing. The withdrawal must
   * be acknowledged: until then the old challenge could still verify, so a failure keeps the step.
   */
  changeNumber(): Promise<SetupFocus> {
    return this.leaveChallenge(true);
  }

  /** Like `changeNumber`, clearing the number. */
  cancelChallenge(): Promise<SetupFocus> {
    return this.leaveChallenge(false);
  }

  /** Back within setup. Returns `false` when there is nothing to step back from (let the system handle it). */
  back(): boolean {
    if (this.disposed || this.phase !== "parent" || this.parentStep === "phone") return false;
    if (!this.busy) void this.cancelChallenge();
    return true;
  }

  // Level

  selectStage(stage: Stage): void {
    if (this.busy || this.phase !== "level" || this.stage === stage) return;
    this.stage = stage;
    const chosen = this.status?.levels.find((level) => level.id === this.levelId);
    if (chosen && chosen.stage !== stage) this.levelId = null;
    this.levelError = null;
    this.formError = null;
    this.changed();
  }

  selectLevel(levelId: LevelId): void {
    if (this.busy || this.phase !== "level") return;
    const level = this.status?.levels.find((entry) => entry.id === levelId);
    if (!level) return;
    this.stage = level.stage;
    this.levelId = levelId;
    this.levelError = null;
    this.formError = null;
    this.changed();
  }

  /** Sets the account level. Repeating the same level is safe, so Try again repeats it unchanged. */
  async finish(): Promise<SetupFocus> {
    if (this.busy || this.phase !== "level") return null;
    const levelId = this.levelId;
    this.formError = null;
    if (!levelId) {
      this.levelError = SETUP_MESSAGES.levelRequired;
      this.changed();
      return "level";
    }
    this.busy = true;
    this.changed();
    const result = await this.deps.service.chooseLevel(levelId, this.call());
    if (this.ignored(result)) return null;
    this.busy = false;
    // `PROFILE_INCOMPLETE`: the parent isn't verified, or a level is already set. The service decides.
    if (result.ok || result.error === "profile_incomplete" || result.error === "setup_complete") {
      await this.load("after");
      return null;
    }
    return this.failed(result.error);
  }

  /** The screen closed or the account ended: stop every check and ignore late results. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;
    this.cancelTimer();
    this.controller.abort();
    this.loadController?.abort();
    this.epoch += 1;
    this.link = null;
    this.codeChallenge = null;
    this.code = "";
    this.parentPhone = "";
    this.accountPhone = null;
  }

  // Internals

  private call() {
    return { scope: this.deps.scope, signal: this.controller.signal };
  }

  /** True when the answer must not commit (disposed, cancelled or the account signed out). */
  private ignored(result: SetupResult<unknown>): boolean {
    if (this.disposed || !this.deps.scope.isActive) return true;
    return !result.ok && (result.error === "cancelled" || result.error === "unauthenticated");
  }

  /**
   * `initial`: show loading, failure replaces the view. `after`: a step was acknowledged; keep the view busy
   * and show the failure if the next step can't be read. `refresh`: quiet; a failure keeps the current view.
   */
  private async load(mode: "initial" | "after" | "refresh"): Promise<void> {
    if (this.disposed || (mode === "refresh" && this.loading)) return;
    this.loadController?.abort();
    const controller = new AbortController();
    this.loadController = controller;
    this.loading = true;
    if (mode === "initial") {
      this.phase = "loading";
      this.changed();
    } else if (mode === "after") {
      this.busy = true;
      this.changed();
    }
    const result = await this.deps.service.readSetup({ scope: this.deps.scope, signal: controller.signal });
    if (this.loadController !== controller) return;
    this.loadController = null;
    this.loading = false;
    if (this.ignored(result)) return;
    if (mode === "after") this.busy = false;
    if (!result.ok) {
      if (result.error === "student_required") {
        this.enter("blocked");
      } else if (mode !== "refresh") {
        this.formError = setupFailureMessage(result.error);
        this.enter("failed");
      }
      return;
    }
    // A quiet refresh never interrupts work in progress on the same step.
    if (mode === "refresh" && (this.busy || this.status?.nextStep === result.value.nextStep)) {
      this.status = result.value;
      this.methods = result.value.parentMethods;
      return;
    }
    await this.route(result.value);
  }

  private async route(status: SetupStatus): Promise<void> {
    const previous = this.phase;
    this.status = status;
    this.methods = status.parentMethods;
    this.resetChallenge();
    this.formError = null;
    this.notice = null;
    if (status.nextStep === "parent") {
      if (previous !== "parent") await this.resume(status);
      else this.enter("parent");
      return;
    }
    if (status.nextStep === "level") {
      this.parentPhone = "";
      if (previous !== "level") {
        this.stage = levelsByStage(status.levels)[0]?.stage ?? null;
        this.levelId = null;
        this.levelError = null;
      }
      this.enter("level");
      return;
    }
    this.parentPhone = "";
    this.enter("complete");
  }

  /** Restores an interrupted parent challenge: an open link first, then an open code, else the number. */
  private async resume(status: SetupStatus): Promise<void> {
    this.parentStep = "phone";
    const pending = status.parentLink;
    if (pending && pending.status === "pending" && this.canUseLink && !this.linkPastGrace(pending)) {
      this.adoptLink({ ...pending, link: null });
      this.enter("parent");
      return;
    }
    if (pending && pending.status !== "none" && pending.status !== "verified") this.parentPhone = national(pending.phone);
    if (this.canUseCode) {
      this.busy = true;
      this.phase = "parent";
      this.changed();
      const result = await this.deps.service.readParentCode(this.call());
      if (this.ignored(result)) return;
      this.busy = false;
      if (result.ok) {
        const resend = result.value.retryAt ? parseTime(result.value.retryAt) : null;
        if (result.value.challenge) {
          this.adoptCode(result.value.challenge);
        } else if (resend !== null) {
          this.blockedUntil = resend;
        }
      }
      // An unreadable code state starts at the number: a new request supersedes any open code.
    }
    this.enter("parent");
  }

  private enter(phase: SetupPhase): void {
    this.phase = phase;
    this.changed();
    if (phase !== "parent" || this.parentStep !== "link" || this.linkState !== "waiting") return;
    // A restored link is checked at once: the parent may have answered while the app was away.
    if (this.link?.link) this.schedule(PARENT_POLL_MS);
    else void this.check();
  }

  private async openLink(phone: string): Promise<SetupFocus> {
    const epoch = ++this.epoch;
    this.cancelTimer();
    this.busy = true;
    this.formError = null;
    this.notice = null;
    this.changed();
    const result = await this.deps.service.openParentLink(phone, this.call());
    if (epoch !== this.epoch || this.ignored(result)) return null;
    this.busy = false;
    if (result.ok) {
      this.adoptLink(result.value);
      this.parentPhone = national(phone);
      this.changed();
      this.schedule(PARENT_POLL_MS);
      await this.shareLink();
      return null;
    }
    if (result.error === "link_unavailable") {
      // Links are off: use the code fallback for the same number.
      this.methods = this.methods.filter((method) => method !== "whatsapp_link");
      if (!this.methods.includes("code")) this.methods = [...this.methods, "code"];
      return this.sendCode(phone);
    }
    this.schedule(PARENT_POLL_MS);
    return this.failed(result.error, result.retryAfter);
  }

  private async sendCode(phone: string, resend = false): Promise<SetupFocus> {
    const epoch = ++this.epoch;
    this.cancelTimer();
    this.busy = true;
    this.formError = null;
    this.notice = null;
    this.changed();
    const result = await this.deps.service.sendParentCode(phone, this.call());
    if (epoch !== this.epoch || this.ignored(result)) return null;
    this.busy = false;
    if (result.ok) {
      this.link = null;
      this.adoptCode(result.value);
      this.parentPhone = national(phone);
      if (resend) this.notice = SETUP_MESSAGES.codeResent;
      this.changed();
      return "code";
    }
    if (resend && result.error === "cooldown" && result.retryAfter) {
      this.resendAt = this.clock.now() + result.retryAfter * 1000;
    }
    return this.failed(result.error, result.retryAfter);
  }

  private adoptLink(link: ParentLink | (Omit<ParentLink, "link"> & { link: null })): void {
    this.codeChallenge = null;
    this.link = {
      id: link.id,
      phone: link.phone,
      link: link.link,
      expiresAt: parseTime(link.expiresAt),
      retryAt: parseTime(link.retryAt),
    };
    this.linkState = "waiting";
    this.offline = false;
    this.failures = 0;
    this.parentStep = "link";
  }

  private adoptCode(challenge: ParentCodeChallenge): void {
    this.link = null;
    this.codeChallenge = { id: challenge.id, phone: challenge.phone, expiresAt: parseTime(challenge.expiresAt) };
    this.resendAt = parseTime(challenge.retryAt);
    this.code = "";
    this.codeError = null;
    this.codeEnded = false;
    this.parentStep = "code";
  }

  private linkPastGrace(link: { expiresAt: string }): boolean {
    const expires = parseTime(link.expiresAt);
    return expires !== null && this.clock.now() > expires + SIGNUP_DELIVERY_GRACE_MS;
  }

  private schedule(ms: number): void {
    this.cancelTimer();
    if (!this.active || this.phase !== "parent" || this.parentStep !== "link" || this.linkState !== "waiting") return;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      void this.check();
    }, ms);
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  /** One link status check, then the next is scheduled while still waiting and active. */
  private async check(): Promise<void> {
    const link = this.link;
    if (!link || !this.active || this.checkingEpoch === this.epoch || this.parentStep !== "link" || this.linkState !== "waiting") return;
    this.cancelTimer();
    if (link.expiresAt !== null && this.clock.now() > link.expiresAt + SIGNUP_DELIVERY_GRACE_MS) {
      this.endLink("expired");
      return;
    }
    const epoch = this.epoch;
    this.checkingEpoch = epoch;
    const result = await this.deps.service.readParentLink(this.call());
    if (this.checkingEpoch === epoch) this.checkingEpoch = null;
    if (epoch !== this.epoch || this.ignored(result) || this.linkState !== "waiting") return;
    if (!result.ok) {
      if (result.error === "student_required") return this.enter("blocked");
      this.failures += 1;
      const offline = this.failures >= OFFLINE_AFTER;
      if (offline !== this.offline) {
        this.offline = offline;
        this.changed();
      }
      this.schedule(PARENT_POLL_MS);
      return;
    }
    this.failures = 0;
    if (this.offline) {
      this.offline = false;
      this.changed();
    }
    const status: ParentLinkStatus = result.value;
    if (status.status === "verified") {
      this.cancelTimer();
      await this.load("after");
      return;
    }
    // Another link for this account (another device or the web portal) replaced this one.
    if (status.status === "none" || status.id !== link.id) return this.endLink("superseded");
    if (status.status === "pending") return this.schedule(PARENT_POLL_MS);
    this.endLink(status.status);
  }

  private endLink(reason: "expired" | "locked" | "superseded"): void {
    this.cancelTimer();
    this.offline = false;
    this.linkState = "ended";
    if (this.link) this.link = { ...this.link, link: null };
    this.formError =
      reason === "expired" ? SETUP_MESSAGES.linkExpired : reason === "locked" ? SETUP_MESSAGES.linkLocked : SETUP_MESSAGES.linkSuperseded;
    this.changed();
  }

  private async leaveChallenge(keepPhone: boolean): Promise<SetupFocus> {
    if (this.busy || this.phase !== "parent" || this.parentStep === "phone") return null;
    const link = this.link;
    const code = this.codeChallenge;
    const phone = link?.phone ?? code?.phone ?? null;
    this.cancelTimer();
    // An ended link can't verify any more; nothing to withdraw.
    const withdraw = link && this.linkState === "waiting" ? link : null;
    if (withdraw || code) {
      const epoch = ++this.epoch;
      this.busy = true;
      this.formError = null;
      this.notice = null;
      this.changed();
      const result: SetupResult<unknown> = withdraw
        ? await this.deps.service.withdrawParentLink(withdraw.id, this.call())
        : await this.deps.service.cancelParentCode(code!.id, this.call());
      if (epoch !== this.epoch || this.ignored(result)) return null;
      this.busy = false;
      if (!result.ok) {
        if (result.error === "setup_complete") {
          await this.load("after");
          return null;
        }
        this.formError = SETUP_MESSAGES.cancelFailed;
        this.changed();
        if (this.parentStep === "link") this.schedule(PARENT_POLL_MS);
        return null;
      }
    }
    this.epoch += 1;
    this.resetChallenge();
    this.parentStep = "phone";
    this.parentPhone = keepPhone && phone ? national(phone) : "";
    this.formError = null;
    this.changed();
    return "phone";
  }

  private failed(error: SetupFailure, retryAfter?: number): SetupFocus {
    if (error === "student_required") {
      this.enter("blocked");
      return null;
    }
    if (error === "setup_complete") {
      void this.load("after");
      return null;
    }
    if ((error === "cooldown" || error === "rate_limited") && retryAfter) {
      this.blockedUntil = this.clock.now() + retryAfter * 1000;
    }
    if (this.parentStep === "phone" && (error === "same_phone" || error === "invalid_phone" || error === "unsupported_recipient")) {
      this.phoneError = setupFailureMessage(error);
      this.changed();
      return "phone";
    }
    this.formError = setupFailureMessage(error);
    this.changed();
    return null;
  }

  private resetChallenge(): void {
    this.cancelTimer();
    this.link = null;
    this.codeChallenge = null;
    this.linkState = "waiting";
    this.code = "";
    this.codeError = null;
    this.codeEnded = false;
    this.resendAt = null;
    this.offline = false;
    this.failures = 0;
    this.checkingEpoch = null;
    this.parentStep = "phone";
    this.phoneError = null;
  }
}
