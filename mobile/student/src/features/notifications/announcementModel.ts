import type {
  AnnouncementDetail,
  NotificationsFailure,
  NotificationsService,
  ReactionSummary,
  StudentReaction,
} from "../../api/notifications.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { applyOptimisticReaction, isStudentReaction } from "./present.ts";

export type AnnouncementDetailState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "loading"; academyId: string; announcementId: string }>
  | Readonly<{ status: "ready"; announcement: AnnouncementDetail }>
  | Readonly<{ status: "withdrawn" }>
  | Readonly<{ status: "unavailable" }>
  | Readonly<{ status: "failed"; academyId: string; announcementId: string; message: string }>;

export type AnnouncementModelDeps = Readonly<{
  service: NotificationsService;
  scope: AccountScope;
  onOpenedRead?: (announcementId: string) => void;
  onRemoved?: (announcementId: string) => void;
}>;

function loadErrorMessage(error: NotificationsFailure): string {
  if (error === "network") return "Couldn't connect. Check your internet connection and try again.";
  if (error === "rate_limited") return "Too many requests. Wait a moment and try again.";
  return "Couldn't open this announcement.";
}

/**
 * Announcement detail & reaction controller.
 *
 * Reaction writes are race-safe and retry-safe:
 * - Each user selection increments `reactionSeq`; any response for an older sequence is ignored so
 *   an out-of-order reply can never overwrite a newer selection.
 * - Sends desired state (`PUT { emoji }` or `DELETE`), never a blind toggle.
 * - On failure: keeps the sheet open with the last confirmed reaction summary, surfaces an error
 *   with retry, and on `outcome_unknown` reconciles against the server before retrying.
 * - On withdrawal or lost authority: clears content and controls immediately and notifies the inbox.
 */
export class AnnouncementDetailModel extends Model {
  state: AnnouncementDetailState = { status: "idle" };
  reactionBusy = false;
  reactionError: string | null = null;
  pendingRetryChoice: StudentReaction | null | undefined = undefined;

  private readonly deps: AnnouncementModelDeps;
  private readonly openRequest = new LatestRequest();
  private confirmed: ReactionSummary = { reactions: [], myReaction: null };
  private reactionSeq = 0;
  private disposed = false;

  constructor(deps: AnnouncementModelDeps) {
    super();
    this.deps = deps;
  }

  open(academyId: string, announcementId: string): void {
    if (this.disposed || !this.deps.scope.isActive) return;
    this.reactionSeq += 1;
    this.reactionBusy = false;
    this.reactionError = null;
    this.pendingRetryChoice = undefined;
    this.state = { status: "loading", academyId, announcementId };
    this.changed();
    void this.fetchAnnouncement(academyId, announcementId);
  }

  retry(): void {
    if (this.disposed || this.state.status !== "failed") return;
    this.open(this.state.academyId, this.state.announcementId);
  }

  close(): void {
    this.openRequest.cancel();
    this.reactionSeq += 1;
    this.reactionBusy = false;
    this.reactionError = null;
    this.pendingRetryChoice = undefined;
    this.state = { status: "idle" };
    this.changed();
  }

  /** Selects `emoji` (or removes it when tapping the already-selected emoji). */
  async toggleReaction(emoji: StudentReaction): Promise<void> {
    if (this.disposed || this.state.status !== "ready" || !isStudentReaction(emoji)) return;
    const currentMine = this.state.announcement.myReaction;
    const desired: StudentReaction | null = currentMine === emoji ? null : emoji;
    await this.commitReaction(desired);
  }

  /** Retries the last failed reaction choice (or reconciles first if outcome was unknown). */
  async retryReaction(): Promise<void> {
    if (this.disposed || this.state.status !== "ready" || this.pendingRetryChoice === undefined) return;
    await this.commitReaction(this.pendingRetryChoice);
  }

  dispose(): void {
    this.disposed = true;
    this.openRequest.cancel();
    this.reactionSeq += 1;
  }

  private async fetchAnnouncement(academyId: string, announcementId: string): Promise<void> {
    const ticket = this.openRequest.begin();
    const result = await this.deps.service.openAnnouncement({
      scope: this.deps.scope,
      academyId,
      announcementId,
      signal: ticket.signal,
    });
    if (this.disposed || !this.deps.scope.isActive || !ticket.isCurrent()) return;

    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (result.error === "withdrawn") {
        this.state = { status: "withdrawn" };
        this.deps.onRemoved?.(announcementId);
        this.changed();
        return;
      }
      if (result.error === "not_found" || result.error === "forbidden") {
        this.state = { status: "unavailable" };
        this.deps.onRemoved?.(announcementId);
        this.changed();
        return;
      }
      this.state = { status: "failed", academyId, announcementId, message: loadErrorMessage(result.error) };
      this.changed();
      return;
    }

    const opened = result.value;
    if (opened.state !== "published") {
      this.state = { status: opened.state };
      this.deps.onRemoved?.(announcementId);
      this.changed();
      return;
    }

    this.confirmed = { reactions: opened.reactions, myReaction: opened.myReaction };
    this.state = { status: "ready", announcement: opened };
    this.deps.onOpenedRead?.(announcementId);
    this.changed();
  }

  private async commitReaction(desired: StudentReaction | null): Promise<void> {
    if (this.state.status !== "ready") return;
    const { academyId, id } = this.state.announcement;
    const seq = ++this.reactionSeq;
    this.reactionBusy = true;
    this.reactionError = null;
    this.pendingRetryChoice = undefined;

    const optimisticReactions = applyOptimisticReaction(
      this.confirmed.reactions,
      this.confirmed.myReaction,
      desired,
    );
    this.state = {
      status: "ready",
      announcement: {
        ...this.state.announcement,
        reactions: optimisticReactions,
        myReaction: desired,
      },
    };
    this.changed();

    const result = await this.deps.service.setReaction({
      scope: this.deps.scope,
      academyId,
      announcementId: id,
      emoji: desired,
    });

    if (this.disposed || !this.deps.scope.isActive || seq !== this.reactionSeq) return;
    this.reactionBusy = false;

    if (result.ok) {
      this.confirmed = result.value;
      if (this.state.status === "ready" && this.state.announcement.id === id) {
        this.state = {
          status: "ready",
          announcement: {
            ...this.state.announcement,
            reactions: result.value.reactions,
            myReaction: result.value.myReaction,
          },
        };
      }
      this.changed();
      return;
    }

    if (result.error === "cancelled" || result.error === "unauthenticated") {
      this.changed();
      return;
    }

    if (result.error === "withdrawn") {
      this.state = { status: "withdrawn" };
      this.deps.onRemoved?.(id);
      this.changed();
      return;
    }

    if (result.error === "not_found" || result.error === "forbidden") {
      this.state = { status: "unavailable" };
      this.deps.onRemoved?.(id);
      this.changed();
      return;
    }

    // Restore last confirmed reaction state and keep sheet open with retry.
    if (this.state.status === "ready" && this.state.announcement.id === id) {
      this.state = {
        status: "ready",
        announcement: {
          ...this.state.announcement,
          reactions: this.confirmed.reactions,
          myReaction: this.confirmed.myReaction,
        },
      };
    }

    if (result.error === "outcome_unknown") {
      this.reactionError = "Couldn't confirm your reaction. Checking current status…";
      this.pendingRetryChoice = desired;
      this.changed();
      await this.reconcile(academyId, id, seq);
      return;
    }

    this.reactionError =
      result.error === "network"
        ? "Couldn't save your reaction. Check your connection and try again."
        : "Couldn't save your reaction. Try again.";
    this.pendingRetryChoice = desired;
    this.changed();
  }

  private async reconcile(academyId: string, announcementId: string, seq: number): Promise<void> {
    const check = await this.deps.service.openAnnouncement({
      scope: this.deps.scope,
      academyId,
      announcementId,
    });
    if (this.disposed || !this.deps.scope.isActive || seq !== this.reactionSeq) return;
    if (!check.ok) {
      this.reactionError = "Couldn't confirm your reaction. Try again.";
      this.changed();
      return;
    }
    if (check.value.state !== "published") {
      this.state = { status: check.value.state };
      this.deps.onRemoved?.(announcementId);
      this.changed();
      return;
    }
    this.confirmed = { reactions: check.value.reactions, myReaction: check.value.myReaction };
    this.state = { status: "ready", announcement: check.value };
    if (check.value.myReaction === this.pendingRetryChoice) {
      this.reactionError = null;
      this.pendingRetryChoice = undefined;
    } else {
      this.reactionError = "Your reaction wasn't saved. Try again.";
    }
    this.changed();
  }
}
