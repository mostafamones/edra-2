import type {
  AcademicNoteListItem,
  AcademicNotesFailure,
  AcademicNotesService,
} from "../../api/academicNotes.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { CAIRO_TIME_ZONE } from "../notifications/present.ts";

export type AcademicNotesPhase = "loading" | "ready" | "failed";

export type AcademicNotesModelDeps = Readonly<{
  service: AcademicNotesService;
  scope: AccountScope;
  initialAcademyId?: string | null;
  onUnreadChanged?: (unread: number) => void;
  onContextLost?: () => void;
}>;

function errorMessage(error: AcademicNotesFailure): string {
  switch (error) {
    case "network":
      return "Couldn't connect. Check your internet connection and try again.";
    case "rate_limited":
      return "Too many requests. Wait a moment and try again.";
    default:
      return "Couldn't load academic notes.";
  }
}

/**
 * Profile -> Academic notes list model for one signed-in account.
 * Manages academy filter, keyset pagination, pull-to-refresh, shared read-state updates,
 * and immediate removal of retracted/unavailable notes. Ignores stale responses after
 * academy or account changes.
 */
export class AcademicNotesModel extends Model {
  phase: AcademicNotesPhase = "loading";
  academyId: string | null;
  timeZone = CAIRO_TIME_ZONE;
  items: readonly AcademicNoteListItem[] = [];
  unread = 0;
  hasMore = false;
  refreshing = false;
  loadingMore = false;
  error: string | null = null;
  refreshError: string | null = null;
  actionError: string | null = null;

  private readonly deps: AcademicNotesModelDeps;
  private readonly request = new LatestRequest();
  private disposed = false;

  constructor(deps: AcademicNotesModelDeps) {
    super();
    this.deps = deps;
    this.academyId = deps.initialAcademyId ?? null;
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

    const academyAtStart = this.academyId;
    const result = await this.deps.service.list({
      scope: this.deps.scope,
      academyId: academyAtStart,
      before: last.createdAt,
      beforeId: last.id,
      limit: 30,
    });
    if (this.disposed || !this.deps.scope.isActive || this.academyId !== academyAtStart) return;

    this.loadingMore = false;
    if (result.ok) {
      const seen = new Set(this.items.map((item) => item.id));
      const appended = result.value.items.filter((item) => !seen.has(item.id));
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

  /** Called when an academic note is opened and confirmed read by the server. */
  markReadLocally(noteId: string): void {
    if (this.disposed) return;
    const existing = this.items.find((item) => item.id === noteId);
    if (!existing || existing.read) return;
    this.items = this.items.map((item) => (item.id === noteId ? { ...item, read: true } : item));
    this.unread = Math.max(0, this.unread - 1);
    this.deps.onUnreadChanged?.(this.unread);
    this.changed();
  }

  /** Removes a retracted or newly unavailable academic note from the list immediately. */
  removeLocally(noteId: string): void {
    if (this.disposed) return;
    const existing = this.items.find((item) => item.id === noteId);
    if (!existing) return;
    this.items = this.items.filter((item) => item.id !== noteId);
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
      limit: 30,
      signal: ticket.signal,
    });

    if (
      this.disposed ||
      !this.deps.scope.isActive ||
      !ticket.isCurrent() ||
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
