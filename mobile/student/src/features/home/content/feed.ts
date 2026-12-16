import type { HomeAcademy, StudentHome, StudentHomeFailure, StudentHomeService } from "../../../api/studentHome.ts";
import { Model } from "../../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../../core/scope.ts";
import type { StudentSummarySource } from "../seams.ts";
import type { HomeSelection } from "../selection.ts";
import { HOME_CONTENT_MESSAGES } from "./messages.ts";

/**
 * - `idle`: nothing to show (no selection yet, or the selection needs no content).
 * - `loading`: the first read for this selection; sections show layout-matched skeletons.
 * - `ready`: `home` belongs to the current selection. A quiet refresh keeps it until a newer answer.
 * - `failed`: the first read failed; Try again. Never presented as empty.
 */
export type FeedState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "ready"; home: StudentHome }>
  | Readonly<{ status: "failed"; message: string }>;

export type HomeFeedDependencies = Readonly<{
  /** `null` while the Home API isn't bound: the feed stays idle and Home shows the academy context only. */
  service: StudentHomeService | null;
  /** The signed-in account. Nothing commits after it ends. */
  scope: AccountScope;
  /**
   * The academy context may have changed under Home: a 404 for the selected academy (disconnected) or a
   * blocking 403. Home reloads its academy list, which settles the selection or blocks the account.
   */
  onContextLost: () => void;
}>;

const keyOf = (selection: HomeSelection) => (selection.kind === "all" ? "all" : selection.academyId);

function messageOf(error: StudentHomeFailure): string {
  switch (error) {
    case "network":
      return HOME_CONTENT_MESSAGES.network;
    case "rate_limited":
      return HOME_CONTENT_MESSAGES.rateLimited;
    default:
      return HOME_CONTENT_MESSAGES.loadFailed;
  }
}

/**
 * Home's content (Continue learning, next class, Today, My records, preferred name and unread count) for the
 * current selection of one signed-in account. A new selection drops the previous academy's items at once
 * and supersedes its request; a refresh (`refreshCount`) re-reads quietly while the current view stays.
 * Answers for an older selection, an older request or an ended account are dropped.
 */
export class HomeFeedModel extends Model {
  state: FeedState = { status: "idle" };
  /** A quiet refresh failed while the current content stays. Cleared by the next read. */
  refreshError: string | null = null;
  /** A quiet refresh is in flight. */
  refreshing = false;
  /**
   * Account-wide parts of the latest answer, kept across selections so the greeting, avatar and selector
   * artwork don't flicker while another academy loads. A failed source keeps the previous value.
   */
  account: StudentHome["account"] | null = null;
  unread: number | null = null;
  academies: readonly HomeAcademy[] = [];

  private readonly deps: HomeFeedDependencies;
  private readonly request = new LatestRequest();
  private key: string | null = null;
  private selection: HomeSelection | null = null;
  private refreshCount = 0;
  private disposed = false;

  constructor(deps: HomeFeedDependencies) {
    super();
    this.deps = deps;
  }

  get bound(): boolean {
    return this.deps.service !== null;
  }

  /**
   * The state to render for `selection`. Until the feed has switched to it (the switch happens after the
   * render that changed the selection), it reads as loading, so another academy's items never show.
   */
  stateFor(selection: HomeSelection): FeedState {
    if (!this.bound) return { status: "idle" };
    return this.key === keyOf(selection) ? this.state : { status: "loading" };
  }

  /** The Home academy entry (artwork, access flags) from the latest answer. */
  academy(academyId: string): HomeAcademy | null {
    return this.academies.find((academy) => academy.id === academyId) ?? null;
  }

  /**
   * Shows `selection` (or nothing for `null`). A different selection loads afresh; the same selection with
   * a higher `refreshCount` re-reads quietly. Anything else is a no-op, so it is safe to call on every render.
   */
  show(selection: HomeSelection | null, refreshCount: number): void {
    if (this.disposed || !this.bound) return;
    const key = selection ? keyOf(selection) : null;
    if (key === this.key) {
      if (selection && refreshCount > this.refreshCount) {
        this.refreshCount = refreshCount;
        void this.read(selection, this.state.status === "ready");
      }
      return;
    }
    this.key = key;
    this.selection = selection;
    this.refreshCount = refreshCount;
    this.refreshError = null;
    this.refreshing = false;
    if (!selection) {
      this.request.cancel();
      this.state = { status: "idle" };
      this.changed();
      return;
    }
    void this.read(selection, false);
  }

  /** Re-read the current selection: afresh after a failure, quietly while content is shown (a failed source). */
  retry(): void {
    if (this.disposed || !this.bound || !this.selection) return;
    void this.read(this.selection, this.state.status === "ready");
  }

  dispose(): void {
    this.disposed = true;
    this.request.cancel();
  }

  private async read(selection: HomeSelection, quiet: boolean): Promise<void> {
    const service = this.deps.service;
    if (!service) return;
    const ticket = this.request.begin();
    const key = keyOf(selection);
    this.refreshError = null;
    this.refreshing = quiet;
    if (!quiet) this.state = { status: "loading" };
    this.changed();
    const result = await service.read({
      scope: this.deps.scope,
      signal: ticket.signal,
      academyId: selection.kind === "all" ? null : selection.academyId,
    });
    if (this.disposed || !this.deps.scope.isActive || !ticket.isCurrent() || this.key !== key) return;
    this.refreshing = false;
    if (result.ok) {
      const home = result.value;
      const failed = new Set(home.unavailable.map((entry) => entry.section));
      if (!failed.has("account")) this.account = home.account;
      if (!failed.has("notifications")) this.unread = home.unread;
      this.academies = home.academies;
      this.state = { status: "ready", home };
      this.changed();
      return;
    }
    switch (result.error) {
      case "cancelled":
      case "unauthenticated":
        // The session decides; an ended account commits nothing.
        this.changed();
        return;
      case "not_connected":
      case "student_required":
      case "phone_unverified":
        // Authority changed: clear this academy's content and let Home re-read its academy list.
        this.request.cancel();
        this.account = null;
        this.unread = null;
        this.academies = [];
        this.key = null;
        this.selection = null;
        this.state = { status: "loading" };
        this.changed();
        this.deps.onContextLost();
        return;
      default:
        if (quiet && this.state.status === "ready") this.refreshError = messageOf(result.error);
        else this.state = { status: "failed", message: messageOf(result.error) };
        this.changed();
    }
  }
}

/** The student summary for empty Home (no academy): the preferred name and unread count from All academies. */
export function homeSummarySource(service: StudentHomeService): StudentSummarySource {
  return {
    read: async ({ scope, signal }) => {
      const result = await service.read({ scope, signal, academyId: null });
      if (!result.ok) throw new Error(result.error);
      const failed = new Set(result.value.unavailable.map((entry) => entry.section));
      return {
        preferredName: failed.has("account") ? null : result.value.account.name,
        hasUnread: failed.has("notifications") ? null : result.value.unread > 0,
        avatarUrl: failed.has("account") ? null : result.value.account.avatarUrl,
      };
    },
  };
}
