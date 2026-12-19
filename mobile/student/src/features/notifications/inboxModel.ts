import type {
  InboxFilter,
  InboxItem,
  NotificationsFailure,
  NotificationsService,
} from "../../api/notifications.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { CAIRO_TIME_ZONE } from "./present.ts";

export type InboxPhase = "loading" | "ready" | "failed";

export type InboxModelDeps = Readonly<{
  service: NotificationsService;
  scope: AccountScope;
  initialAcademyId?: string | null;
  initialFilter?: InboxFilter;
  onUnreadChanged?: (unread: number) => void;
  onContextLost?: () => void;
}>;

function errorMessage(error: NotificationsFailure): string {
  switch (error) {
    case "network":
      return "Couldn't connect. Check your internet connection and try again.";
    case "rate_limited":
      return "Too many requests. Wait a moment and try again.";
    default:
      return "Couldn't load notifications.";
  }
}

/**
 * Notifications inbox model for one signed-in account. Manages All / Unread / Announcements filter,
 * optional academy scope, keyset pagination, pull-to-refresh, read-on-open, mark-all-read, and
 * removal of withdrawn announcements. Ignores stale responses after filter/academy/account changes.
 */
export class NotificationsInboxModel extends Model {
  phase: InboxPhase = "loading";
  filter: InboxFilter;
  academyId: string | null;
  timeZone = CAIRO_TIME_ZONE;
  items: readonly InboxItem[] = [];
  unread = 0;
  hasMore = false;
  refreshing = false;
  loadingMore = false;
  markingAllRead = false;
  error: string | null = null;
  refreshError: string | null = null;
  actionError: string | null = null;

  private readonly deps: InboxModelDeps;
  private readonly request = new LatestRequest();
  private disposed = false;

  constructor(deps: InboxModelDeps) {
    super();
    this.deps = deps;
    this.academyId = deps.initialAcademyId ?? null;
    this.filter = deps.initialFilter ?? "all";
  }

  start(): void {
    if (this.disposed) return;
    void this.fetchPage(false);
  }

  refresh(): void {
    if (this.disposed || this.phase === "loading") return;
    void this.fetchPage(this.phase === "ready");
  }

  retry(): void {
    if (this.disposed) return;
    void this.fetchPage(this.phase === "ready");
  }

  setFilter(next: InboxFilter): void {
    if (this.disposed || this.filter === next) return;
    this.filter = next;
    this.actionError = null;
    this.refreshError = null;
    this.items = [];
    this.hasMore = false;
    this.phase = "loading";
    this.changed();
    void this.fetchPage(false);
  }

  setAcademy(next: string | null): void {
    if (this.disposed || this.academyId === next) return;
    this.academyId = next;
    this.actionError = null;
    this.refreshError = null;
    this.items = [];
    this.hasMore = false;
    this.phase = "loading";
    this.changed();
    void this.fetchPage(false);
  }

  async loadMore(): Promise<void> {
    if (this.disposed || this.phase !== "ready" || !this.hasMore || this.loadingMore || this.refreshing) return;
    const last = this.items[this.items.length - 1];
    if (!last) return;
    this.loadingMore = true;
    this.actionError = null;
    this.changed();

    const filterAtStart = this.filter;
    const academyAtStart = this.academyId;
    const result = await this.deps.service.list({
      scope: this.deps.scope,
      academyId: academyAtStart,
      filter: filterAtStart,
      before: last.createdAt,
      beforeId: last.id,
      limit: 30,
    });
    if (
      this.disposed ||
      !this.deps.scope.isActive ||
      this.filter !== filterAtStart ||
      this.academyId !== academyAtStart
    ) {
      return;
    }
    this.loadingMore = false;
    if (result.ok) {
      const seen = new Set(this.items.map((item) => `${item.kind}:${item.id}`));
      const appended = result.value.items.filter((item) => !seen.has(`${item.kind}:${item.id}`));
      this.items = [...this.items, ...appended];
      this.unread = result.value.unread;
      this.hasMore = result.value.hasMore;
      this.deps.onUnreadChanged?.(this.unread);
      this.changed();
      return;
    }
    if (result.error !== "cancelled" && result.error !== "unauthenticated") {
      this.actionError = errorMessage(result.error);
    }
    this.changed();
  }

  async markAllRead(): Promise<void> {
    if (this.disposed || this.markingAllRead || this.unread === 0) return;
    this.markingAllRead = true;
    this.actionError = null;
    this.changed();

    const academyAtStart = this.academyId;
    const result = await this.deps.service.markAllRead({
      scope: this.deps.scope,
      academyId: academyAtStart,
    });
    if (this.disposed || !this.deps.scope.isActive) return;
    this.markingAllRead = false;
    if (result.ok) {
      if (this.filter === "unread" && this.academyId === academyAtStart) {
        this.items = [];
        this.hasMore = false;
      } else {
        this.items = this.items.map((item) =>
          academyAtStart === null || item.academyId === academyAtStart ? { ...item, read: true } : item,
        );
      }
      this.unread = academyAtStart === null ? result.value.unread : 0;
      this.deps.onUnreadChanged?.(result.value.unread);
      this.changed();
      return;
    }
    if (result.error === "not_found") {
      this.deps.onContextLost?.();
      this.changed();
      return;
    }
    if (result.error !== "cancelled" && result.error !== "unauthenticated") {
      this.actionError = "Couldn't mark notifications as read. Try again.";
    }
    this.changed();
  }

  /** Marks a non-note notification read on tap (announcements and academic notes mark read on open). */
  async markNotificationRead(item: InboxItem): Promise<void> {
    if (this.disposed || item.kind === "announcement" || item.kind === "academic_note" || item.read) return;
    this.markItemReadLocally(item.id, item.kind);
    const result = await this.deps.service.markRead({
      scope: this.deps.scope,
      academyId: item.academyId,
      notificationId: item.id,
    });
    if (this.disposed || !this.deps.scope.isActive) return;
    if (!result.ok && result.error !== "cancelled" && result.error !== "unauthenticated") {
      // Quietly reconcile on next refresh if write failed.
      this.refreshError = "Couldn't update read status.";
      this.changed();
    }
  }

  /** Called when an announcement is opened and confirmed read by the server. */
  markItemReadLocally(id: string, kind: InboxItem["kind"]): void {
    if (this.disposed) return;
    const existing = this.items.find((item) => item.id === id && item.kind === kind);
    if (!existing || existing.read) return;
    if (this.filter === "unread") {
      this.items = this.items.filter((item) => !(item.id === id && item.kind === kind));
    } else {
      this.items = this.items.map((item) =>
        item.id === id && item.kind === kind ? { ...item, read: true } : item,
      );
    }
    this.unread = Math.max(0, this.unread - 1);
    this.deps.onUnreadChanged?.(this.unread);
    this.changed();
  }

  /** Removes a withdrawn or newly unavailable announcement from the list immediately. */
  removeAnnouncementLocally(id: string): void {
    this.removeItemLocally(id, "announcement");
  }

  /** Removes a retracted or newly unavailable academic note from the list immediately. */
  removeAcademicNoteLocally(id: string): void {
    this.removeItemLocally(id, "academic_note");
  }

  private removeItemLocally(id: string, kind: InboxItem["kind"]): void {
    if (this.disposed) return;
    const existing = this.items.find((item) => item.id === id && item.kind === kind);
    if (!existing) return;
    this.items = this.items.filter((item) => !(item.id === id && item.kind === kind));
    if (!existing.read) {
      this.unread = Math.max(0, this.unread - 1);
      this.deps.onUnreadChanged?.(this.unread);
    }
    this.changed();
  }

  clearActionError(): void {
    if (!this.actionError) return;
    this.actionError = null;
    this.changed();
  }

  dispose(): void {
    this.disposed = true;
    this.request.cancel();
  }

  private async fetchPage(quiet: boolean): Promise<void> {
    const ticket = this.request.begin();
    const filterAtStart = this.filter;
    const academyAtStart = this.academyId;
    this.refreshError = null;
    this.actionError = null;
    if (quiet) {
      this.refreshing = true;
    } else {
      this.phase = "loading";
      this.error = null;
    }
    this.changed();

    const result = await this.deps.service.list({
      scope: this.deps.scope,
      academyId: academyAtStart,
      filter: filterAtStart,
      limit: 30,
      signal: ticket.signal,
    });

    if (
      this.disposed ||
      !this.deps.scope.isActive ||
      !ticket.isCurrent() ||
      this.filter !== filterAtStart ||
      this.academyId !== academyAtStart
    ) {
      return;
    }

    this.refreshing = false;
    if (result.ok) {
      this.phase = "ready";
      this.error = null;
      this.timeZone = result.value.timeZone;
      this.items = result.value.items;
      this.unread = result.value.unread;
      this.hasMore = result.value.hasMore;
      this.deps.onUnreadChanged?.(this.unread);
      this.changed();
      return;
    }

    if (result.error === "cancelled" || result.error === "unauthenticated") {
      this.changed();
      return;
    }

    if (result.error === "not_found" && academyAtStart !== null) {
      // Selected academy is no longer connected; fall back to All academies and notify Home.
      this.academyId = null;
      this.deps.onContextLost?.();
      this.changed();
      void this.fetchPage(false);
      return;
    }

    if (quiet && this.phase === "ready") {
      this.refreshError = errorMessage(result.error);
    } else {
      this.phase = "failed";
      this.error = errorMessage(result.error);
    }
    this.changed();
  }
}
