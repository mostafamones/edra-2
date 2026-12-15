import type { InvitationPreview, InvitationPreviewError, InvitationPreviewResult } from "../../api/invitationPreview.ts";
import type { ExitState, JoinAcademy, JoinIntent, JoinOutcome, JoinService, JoinState } from "../../api/invitations.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import type { InvitationLink } from "../../links/deepLinks.ts";
import type { PendingInvitation } from "../../links/pendingInvitation.ts";
import { EnrollmentDraft, type EnrollmentChoice } from "./enrollment.ts";
import { JOIN_MESSAGES } from "./messages.ts";

export type { EnrollmentChoice } from "./enrollment.ts";

/**
 * - `resolving`: asking the trusted service which path this account takes.
 * - `review`: a unique eligible academy record (`existing`); the student confirms the connection explicitly.
 * - `enroll`: new or returning participation (`enroll`); the student picks a track and group (`draft`).
 * - `connected`: acknowledged by the server (`joined`); the welcome and the academy landing follow.
 * - `exit`: a safe outcome with staff guidance, the booking form, or an invalid invitation (`exit`).
 * - `failed`: the resolution couldn't be read; Try again.
 * - `setup`: the account must finish global setup first (the student continues to it).
 * - `blocked`: not a student account, or the login number is unverified.
 */
export type JoinPhase = "resolving" | "review" | "enroll" | "connected" | "exit" | "failed" | "setup" | "blocked";

export type PreviewState =
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "ready"; preview: InvitationPreview }>
  | Readonly<{ status: "failed"; error: InvitationPreviewError }>;

/**
 * The handoff to the welcome and the academy landing: the academy the server connected, with the artwork the
 * invitation preview showed (its banner, else the academy icon) so the welcome continues the same picture.
 */
export type JoinedAcademy = Readonly<{
  academy: JoinAcademy;
  alreadyConnected: boolean;
  artwork: string | null;
  artworkColor: string | null;
  startYear: number | null;
}>;

/** The enrollment handoff: the offer as resolved, for this invitation kind. */
export type EnrollmentOffer = Extract<JoinState, { result: "enroll" }> & Readonly<{ kind: "invite" | "booking" }>;

export type JoinFlowDependencies = Readonly<{
  join: JoinService;
  preview: (invitation: InvitationLink, signal?: AbortSignal) => Promise<InvitationPreviewResult>;
  /** The signed-in account. A new account gets a new flow. */
  scope: AccountScope;
  /** The pending invitation this flow resolves. A newer invitation gets a new flow. */
  invitation: PendingInvitation;
  /** Publish the destination before clearing the invitation unmounts the host. */
  onConnected?: (joined: JoinedAcademy) => void;
  /** Clears the pending invitation only if it is still this one. */
  clear: (invitation: PendingInvitation, reason?: "invalid") => Promise<void>;
}>;

/**
 * Joining one academy from one pending invitation for one account. The credential-free preview shows the
 * academy and year; the bearer resolution decides the path; only an explicit confirmation of the reviewed
 * resolution (its opaque `confirmation`) links or enrolls. Answers for another account, an older invitation
 * or a superseded request are ignored. A lost completion is repeated unchanged, never assumed.
 */
export class JoinFlow extends Model {
  phase: JoinPhase = "resolving";
  preview: PreviewState = { status: "loading" };
  /** The resolution being shown (`review`, `enroll`, `exit`). */
  state: JoinState | null = null;
  exit: ExitState | null = null;
  joined: JoinedAcademy | null = null;
  /** The enrollment choice last sent; kept through `group_full` and `changed` so the student can pick again. */
  lastChoice: EnrollmentChoice | null = null;
  /** The track and group being chosen for `enroll`; reconciled with every fresh offer. */
  readonly draft = new EnrollmentDraft();
  /** The student said the shown record isn't theirs: staff guidance, nothing sent. */
  disputed = false;
  busy = false;
  error: string | null = null;
  notice: string | null = null;

  private readonly deps: JoinFlowDependencies;
  private readonly resolution = new LatestRequest();
  private readonly previewRequest = new LatestRequest();
  /** The completion awaiting a known outcome; repeated unchanged after a lost answer. */
  private sent: JoinIntent | null = null;
  private started = false;
  private disposed = false;

  constructor(deps: JoinFlowDependencies) {
    super();
    this.deps = deps;
  }

  get invitation(): PendingInvitation {
    return this.deps.invitation;
  }

  /** The academy shown in the header: the preview, else the resolution. */
  get academyName(): string | null {
    if (this.preview.status === "ready") return this.preview.preview.academy.name;
    return this.state?.academy?.name ?? this.joined?.academy.name ?? null;
  }

  /** The offer while enrolling, and while it is being refreshed after a full group or changed choice. */
  get enrollment(): EnrollmentOffer | null {
    const state = this.state;
    if ((this.phase !== "enroll" && !this.refreshing) || state?.result !== "enroll") return null;
    return { ...state, kind: this.deps.invitation.kind === "student" ? "invite" : "booking" };
  }

  /** Resolving again over a shown enrollment offer: keep the choices on screen, disabled. */
  get refreshing(): boolean {
    return this.phase === "resolving" && this.state?.result === "enroll";
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    void this.loadPreview();
    void this.resolve();
  }

  retry(): void {
    if (this.disposed || this.busy || this.sent || this.refreshing) return;
    if (this.preview.status === "failed") void this.loadPreview();
    if (this.phase === "failed") void this.resolve();
  }

  get pendingConfirmation(): boolean {
    return this.sent?.intent === "connect" && this.phase === "review";
  }

  get pendingEnrollment(): boolean {
    return this.sent?.intent === "enroll" && this.phase === "enroll";
  }

  /** Explicitly connect the reviewed record (`existing`). */
  async confirm(): Promise<void> {
    const state = this.state;
    if (this.phase !== "review" || state?.result !== "existing" || this.busy || this.disputed) return;
    await this.complete(this.sent?.intent === "connect" ? this.sent : { intent: "connect", confirmation: state.confirmation });
  }

  /**
   * Enroll with the reviewed offer (`enroll`) and the drafted track and group. The same choice after a lost
   * answer repeats the identical request.
   */
  async enroll(choice: EnrollmentChoice | null = this.draft.choice): Promise<void> {
    const state = this.state;
    if (this.phase !== "enroll" || state?.result !== "enroll" || this.busy) return;
    if (this.sent?.intent === "enroll") {
      await this.complete(this.sent);
      return;
    }
    if (!choice) return;
    this.lastChoice = choice;
    await this.complete({ intent: "enroll", confirmation: state.confirmation, ...choice });
  }

  /** "Not me" on the reviewed record: staff guidance; nothing is sent or created. */
  dispute(disputed: boolean): void {
    if (this.phase !== "review" || this.busy || this.pendingConfirmation) return;
    this.disputed = disputed;
    this.error = null;
    this.changed();
  }

  dispose(): void {
    this.disposed = true;
    this.resolution.cancel();
    this.previewRequest.cancel();
  }

  private get active(): boolean {
    return !this.disposed && this.deps.scope.isActive;
  }

  private async loadPreview(): Promise<void> {
    const ticket = this.previewRequest.begin();
    this.preview = { status: "loading" };
    this.changed();
    const result = await this.deps.preview(this.deps.invitation, ticket.signal);
    if (!this.active || !ticket.isCurrent()) return;
    if (result.ok) {
      this.preview = { status: "ready", preview: result.value };
    } else if (result.error === "cancelled") {
      return;
    } else if (result.error === "invalid" && !this.state && this.phase === "resolving") {
      // A public preview must never override an authenticated offer or an outstanding completion.
      this.preview = { status: "failed", error: "invalid" };
      this.resolution.cancel();
      this.apply({ result: "invalid", academy: null }, "resolve");
      return;
    } else {
      this.preview = { status: "failed", error: result.error };
    }
    this.changed();
  }

  private async resolve(notice: string | null = null): Promise<void> {
    const ticket = this.resolution.begin();
    this.phase = "resolving";
    this.error = null;
    this.notice = notice;
    this.sent = null;
    this.disputed = false;
    this.changed();
    const outcome = await this.deps.join.resolve(this.deps.invitation, { scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent()) return;
    this.handle(outcome, "resolve", notice);
  }

  private async complete(intent: JoinIntent): Promise<void> {
    const ticket = this.resolution.begin();
    this.sent = intent;
    this.busy = true;
    this.error = null;
    this.notice = null;
    this.changed();
    const outcome = await this.deps.join.complete(this.deps.invitation, intent, { scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent()) return;
    this.busy = false;
    this.handle(outcome, "complete");
  }

  private handle(outcome: JoinOutcome, source: "resolve" | "complete", notice: string | null = null): void {
    if (outcome.ok) return this.apply(outcome.value, source, notice);
    switch (outcome.error) {
      case "cancelled":
      case "unauthenticated":
        // The session signs out; nothing to show for this account.
        return;
      case "entry_changed":
        // Nothing was saved. Show the fresh resolution with its own confirmation and ask again.
        this.sent = null;
        this.apply(outcome.state, "resolve", outcome.state.result === "enroll" ? JOIN_MESSAGES.choiceChanged : JOIN_MESSAGES.entryChanged);
        return;
      case "student_required":
        this.phase = "blocked";
        this.error = JOIN_MESSAGES.studentRequired;
        break;
      case "phone_unverified":
        this.phase = "blocked";
        this.error = JOIN_MESSAGES.phoneUnverified;
        break;
      case "invalid":
        this.apply({ result: "invalid", academy: null }, "resolve");
        return;
      default: {
        const message =
          outcome.error === "network" ? JOIN_MESSAGES.network : outcome.error === "rate_limited" ? JOIN_MESSAGES.rateLimited : null;
        if (source === "resolve") {
          this.phase = "failed";
          this.error = message ?? JOIN_MESSAGES.resolveFailed;
        } else {
          // The completion's outcome is unknown or refused: keep the reviewed state and repeat the same request.
          this.error = message ?? JOIN_MESSAGES.confirmFailed;
        }
      }
    }
    this.changed();
  }

  private apply(state: JoinState, source: "resolve" | "complete", notice: string | null = null): void {
    this.notice = notice;
    this.error = null;
    this.busy = false;
    switch (state.result) {
      case "existing":
        this.state = state;
        this.phase = "review";
        this.disputed = false;
        break;
      case "enroll":
        this.state = state;
        this.phase = "enroll";
        this.draft.sync(state, null);
        if (this.draft.notice) this.notice = null;
        break;
      case "connected": {
        this.state = state;
        const preview = this.preview.status === "ready" ? this.preview.preview : null;
        this.joined = {
          academy: state.academy,
          alreadyConnected: source === "resolve" && this.sent === null,
          artwork: preview?.academy.bannerArtwork ?? preview?.academy.icon ?? state.academy.icon,
          artworkColor: preview?.academy.bannerColor ?? null,
          startYear: preview?.startYear ?? null,
        };
        this.phase = "connected";
        this.deps.onConnected?.(this.joined);
        this.sent = null;
        void this.deps.clear(this.deps.invitation);
        break;
      }
      case "invalid":
        void this.deps.clear(this.deps.invitation, "invalid");
      // falls through
      case "staff_help":
      case "level_unavailable":
      case "closed":
      case "unavailable":
      case "form":
        this.state = state;
        this.exit = state;
        this.phase = "exit";
        this.sent = null;
        break;
      case "group_full":
      case "invalid_choice":
      case "changed":
        if (source === "complete") {
          // Resolve again; the level and the last choice stay for the student to pick again.
          void this.resolve(JOIN_MESSAGES.choiceChanged);
          return;
        }
        this.phase = "failed";
        this.error = JOIN_MESSAGES.resolveFailed;
        break;
      case "setup_required":
      case "unverified":
        this.phase = "setup";
        break;
    }
    this.changed();
  }
}
