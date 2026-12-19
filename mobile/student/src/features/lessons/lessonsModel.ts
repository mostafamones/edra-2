import type { LessonScope, LessonsFailure, LessonsService, LibraryAcademy } from "../../api/studentLessons.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import type { HomeSelection } from "../home/selection.ts";
import { lessonsMessageOf } from "./messages.ts";

export type LessonsPhase = "loading" | "ready" | "failed" | "blocked";

export type LessonsModelDependencies = Readonly<{
  service: LessonsService;
  /** The signed-in account. The tab is mounted per account and stops committing once it ends. */
  scope: AccountScope;
  /** Home's shared selection when the tab mounts: one academy, or All academies. */
  selection: HomeSelection;
}>;

const contextKey = (selection: HomeSelection, show: LessonScope) => `${selection.kind === "all" ? "*" : selection.academyId}|${show}`;

/**
 * The Lessons library for one signed-in account in Home's academy context. Reads the selected academy
 * (`academy_id`) or All academies, in My lessons or Show all. A context change (selection or scope) drops
 * the current groups and supersedes every answer in flight, so one academy's or scope's lessons never show
 * under another. Pull-to-refresh keeps the view; a failed academy retries alone while the others stay.
 */
export class LessonsModel extends Model {
  phase: LessonsPhase = "loading";
  /** In My lessons (`mine`) or Show all (`all`). Kept for this tab's lifetime, across selections. */
  show: LessonScope = "mine";
  selection: HomeSelection;
  groups: readonly LibraryAcademy[] = [];
  error: string | null = null;
  refreshing = false;
  /** The last refresh failed while the current view stays valid. */
  refreshError: string | null = null;
  /** Academies whose own retry is in flight. */
  retrying: ReadonlySet<string> = new Set();

  private disconnected = false;
  private readonly deps: LessonsModelDependencies;
  private readonly request = new LatestRequest();
  private readonly academyRequests = new Map<string, LatestRequest>();
  private disposed = false;
  private started = false;
  private refreshCount: number | null = null;

  constructor(deps: LessonsModelDependencies) {
    super();
    this.deps = deps;
    this.selection = deps.selection;
  }

  get key(): string {
    return contextKey(this.selection, this.show);
  }

  start(): void {
    if (this.started || !this.active) return;
    this.started = true;
    void this.load();
  }

  /**
   * Home's context changed. A new selection reloads from scratch; a new Home refresh (`refreshCount`)
   * refreshes in place. The first call only records the count.
   */
  setContext(selection: HomeSelection, refreshCount: number): void {
    if (!this.active) return;
    const previous = this.refreshCount;
    this.refreshCount = refreshCount;
    if (contextKey(selection, this.show) !== this.key) {
      this.selection = selection;
      if (this.started && this.phase !== "blocked") void this.load();
      return;
    }
    if (previous !== null && refreshCount !== previous && this.phase === "ready") void this.quietRefresh();
  }

  setShow(show: LessonScope): void {
    if (!this.active || show === this.show) return;
    this.show = show;
    if (this.started && this.phase !== "blocked") void this.load();
  }

  retry(reloadAcademies?: () => void): void {
    if (!this.active || this.phase === "blocked") return;
    if (this.disconnected && reloadAcademies) return reloadAcademies();
    void this.load();
  }

  refresh(): void {
    if (!this.active || this.phase !== "ready" || this.refreshing) return;
    void this.quietRefresh();
  }

  /** Re-reads one failed academy (`academy_id`) and replaces only its group. */
  retryAcademy(academyId: string): void {
    if (!this.active || this.phase !== "ready" || this.retrying.has(academyId)) return;
    if (!this.groups.some((group) => group.id === academyId && group.status === "failed")) return;
    void this.loadAcademy(academyId);
  }

  dispose(): void {
    this.disposed = true;
    this.cancelAll();
  }

  private get active(): boolean {
    return !this.disposed && this.deps.scope.isActive;
  }

  private cancelAll(): void {
    this.request.cancel();
    for (const request of this.academyRequests.values()) request.cancel();
    this.academyRequests.clear();
    this.retrying = new Set();
  }

  private call(signal: AbortSignal, academyId: string | null) {
    return { scope: this.deps.scope, show: this.show, academyId, signal };
  }

  private block(error: LessonsFailure): void {
    this.cancelAll();
    this.phase = "blocked";
    this.error = lessonsMessageOf(error);
    this.groups = [];
    this.refreshing = false;
    this.refreshError = null;
  }

  private async load(): Promise<void> {
    this.cancelAll();
    const ticket = this.request.begin();
    const key = this.key;
    this.disconnected = false;
    this.phase = "loading";
    this.groups = [];
    this.error = null;
    this.refreshing = false;
    this.refreshError = null;
    this.changed();
    const academyId = this.selection.kind === "academy" ? this.selection.academyId : null;
    const result = await this.deps.service.library(this.call(ticket.signal, academyId));
    if (!this.active || !ticket.isCurrent() || key !== this.key) return;
    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (result.error === "student_required") this.block(result.error);
      else {
        this.disconnected = result.error === "not_connected";
        this.phase = "failed";
        this.error = lessonsMessageOf(result.error);
      }
      this.changed();
      return;
    }
    this.groups = result.value.academies;
    this.phase = "ready";
    this.changed();
  }

  private async quietRefresh(): Promise<void> {
    // A refresh replaces every group, so per-academy retries in flight are superseded.
    for (const request of this.academyRequests.values()) request.cancel();
    this.academyRequests.clear();
    this.retrying = new Set();
    const ticket = this.request.begin();
    const key = this.key;
    this.refreshing = true;
    this.refreshError = null;
    this.changed();
    const academyId = this.selection.kind === "academy" ? this.selection.academyId : null;
    const result = await this.deps.service.library(this.call(ticket.signal, academyId));
    if (!this.active || !ticket.isCurrent() || key !== this.key) return;
    this.refreshing = false;
    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (result.error === "student_required") this.block(result.error);
      // The selected academy left: what was shown is no longer authorized.
      else if (result.error === "not_connected") {
        this.disconnected = true;
        this.groups = [];
        this.phase = "failed";
        this.error = lessonsMessageOf(result.error);
      } else this.refreshError = lessonsMessageOf(result.error);
      this.changed();
      return;
    }
    this.groups = result.value.academies;
    this.changed();
  }

  private async loadAcademy(academyId: string): Promise<void> {
    let slot = this.academyRequests.get(academyId);
    if (!slot) {
      slot = new LatestRequest();
      this.academyRequests.set(academyId, slot);
    }
    const ticket = slot.begin();
    const key = this.key;
    this.retrying = new Set(this.retrying).add(academyId);
    this.changed();
    const result = await this.deps.service.library(this.call(ticket.signal, academyId));
    if (!this.active || !ticket.isCurrent() || key !== this.key) return;
    const retrying = new Set(this.retrying);
    retrying.delete(academyId);
    this.retrying = retrying;
    this.academyRequests.delete(academyId);
    if (result.ok) {
      const fresh = result.value.academies.find((group) => group.id === academyId);
      // Answered without the academy: it is no longer connected, so it leaves the library.
      this.groups = fresh ? this.groups.map((group) => (group.id === academyId ? fresh : group)) : this.groups.filter((group) => group.id !== academyId);
    } else if (result.error === "student_required") {
      this.block(result.error);
    } else if (result.error === "not_connected") {
      this.groups = this.groups.filter((group) => group.id !== academyId);
    }
    // Any other failure keeps the academy's own retry.
    this.changed();
  }
}
