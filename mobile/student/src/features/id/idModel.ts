import type { StudentId, StudentIdsFailure, StudentIdsService } from "../../api/studentIds.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { ID_MESSAGES } from "./messages.ts";

/**
 * - `loading`: reading the IDs.
 * - `ready`: at least one ID; `index` is the one shown.
 * - `empty`: no academy has a current-year record, so there is no ID.
 * - `failed`: couldn't read the IDs; Try again.
 * - `blocked`: not a student account.
 */
export type IdPhase = "loading" | "ready" | "empty" | "failed" | "blocked";

export type IdModelDependencies = Readonly<{
  service: StudentIdsService;
  /** The signed-in account. The screen is mounted per account and stops committing once it ends. */
  scope: AccountScope;
  /** The academy to open (the one selected on Home), or `null` for the first available ID (All academies). */
  academyId: string | null;
}>;

function messageOf(error: StudentIdsFailure): string {
  switch (error) {
    case "network":
      return ID_MESSAGES.network;
    case "rate_limited":
      return ID_MESSAGES.rateLimited;
    case "student_required":
      return ID_MESSAGES.studentRequired;
    default:
      return ID_MESSAGES.loadFailed;
  }
}

/** The index to open: the requested academy's ID, else the first one. Never a remembered earlier choice. */
export function initialIndex(ids: readonly StudentId[], academyId: string | null): number {
  if (academyId === null) return 0;
  const index = ids.findIndex((id) => id.academy.id === academyId);
  return index < 0 ? 0 : index;
}

/**
 * The student's academy IDs for one ID screen visit. Memory only: nothing is persisted, and the codes are
 * dropped on dispose and whenever the account ends, so a late answer never reaches another account.
 */
export class StudentIdModel extends Model {
  phase: IdPhase = "loading";
  ids: readonly StudentId[] = [];
  index = 0;
  error: string | null = null;

  private readonly deps: IdModelDependencies;
  private readonly request = new LatestRequest();
  private started = false;
  private disposed = false;
  private readonly onScopeEnd = () => this.clear();

  constructor(deps: IdModelDependencies) {
    super();
    this.deps = deps;
  }

  get current(): StudentId | null {
    return this.phase === "ready" ? (this.ids[this.index] ?? null) : null;
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.deps.scope.signal.addEventListener("abort", this.onScopeEnd, { once: true });
    void this.load();
  }

  retry(): void {
    if (this.disposed || (this.phase !== "failed" && this.phase !== "empty")) return;
    void this.load();
  }

  /** Show another academy's ID (tab or swipe). */
  show(index: number): void {
    if (this.disposed || this.phase !== "ready" || !Number.isInteger(index) || index === this.index || index < 0 || index >= this.ids.length) return;
    this.index = index;
    this.changed();
  }

  dispose(): void {
    this.disposed = true;
    this.request.cancel();
    this.deps.scope.signal.removeEventListener("abort", this.onScopeEnd);
    this.ids = [];
  }

  private get active(): boolean {
    return !this.disposed && this.deps.scope.isActive;
  }

  /** The account ended: drop every code at once, before the screen closes. */
  private clear(): void {
    this.request.cancel();
    this.ids = [];
    this.index = 0;
    this.phase = "loading";
    this.error = null;
    if (!this.disposed) this.changed();
  }

  private async load(): Promise<void> {
    if (!this.active) return;
    const ticket = this.request.begin();
    this.phase = "loading";
    this.error = null;
    this.ids = [];
    this.changed();
    const result = await this.deps.service.list({ scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent()) return;
    if (!result.ok) {
      // Unauthenticated: the session signs out and the screen closes; cancelled shows nothing.
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      this.phase = result.error === "student_required" ? "blocked" : "failed";
      this.error = messageOf(result.error);
      this.changed();
      return;
    }
    this.ids = result.value;
    this.index = initialIndex(result.value, this.deps.academyId);
    this.phase = result.value.length ? "ready" : "empty";
    this.changed();
  }
}
