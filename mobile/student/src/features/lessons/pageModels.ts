import type { AcademyAccess, ConnectedAcademy } from "../../api/academies.ts";
import type {
  DetailResult,
  LearningReason,
  LessonDetailsService,
  LessonPage,
  LessonScope,
  UnitPage,
} from "../../api/studentLessons.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { accessStatus } from "../academy/messages.ts";
import { LESSONS_MESSAGES, PAGE_MESSAGES, lessonsMessageOf } from "./messages.ts";
import { pathTo, pathToSection, UnitMemory } from "./unitPage.ts";

/**
 * - `loading`: first read (or a read after the page was cleared).
 * - `ready`: `value` holds the authorized page.
 * - `failed`: the first read failed; Try again. Never an empty page.
 * - `missing`: 404 or the academy is no longer connected. Nothing protected is kept; go back.
 * - `unavailable`: learning isn't available in the academy (`reason`). Nothing protected is kept.
 * - `blocked`: a staff account. Nothing more is read.
 */
export type PagePhase = "loading" | "ready" | "failed" | "missing" | "unavailable" | "blocked";

/** Why learning is unavailable: the academy's access, or `unavailable` when the server refused the read. */
export type UnavailableReason = LearningReason;

/** The status line for an academy whose learning is unavailable (never a staff reason). */
export function unavailableStatus(reason: UnavailableReason, academyName: string): { tone: "info" | "danger"; title: string; message?: string } {
  return (reason !== "unavailable" ? accessStatus(reason as AcademyAccess, academyName) : null) ?? { tone: "info", title: LESSONS_MESSAGES.unavailable };
}

/** What the page knows about its owning academy from Home's context. */
export type AcademyContext = Readonly<{
  /** The owning academy in Home's connected list, or `undefined` when it isn't there. */
  academy: ConnectedAcademy | undefined;
  /** Home has a connected list to judge by (it is never empty while the tabs show). */
  known: boolean;
  refreshCount: number;
}>;

export type PageModelDependencies = Readonly<{
  onAccessLost?: () => void;
  service: LessonDetailsService;
  /** The signed-in account. Nothing commits once it ends. */
  scope: AccountScope;
  /** The owning academy; detail pages never follow Home's selection elsewhere. */
  academyId: string;
}>;

/**
 * One unit or lesson page for one account and its owning academy. The newest read alone may commit, and only
 * while the account and page are current. Pull to refresh and Home refreshes keep the view; an authorization
 * failure (404, 403 or a lost academy) clears the protected page at once.
 */
abstract class PageModel<T> extends Model {
  phase: PagePhase = "loading";
  value: T | null = null;
  error: string | null = null;
  reason: UnavailableReason | null = null;
  refreshing = false;
  /** The last refresh failed while the current view stays valid. */
  refreshError: string | null = null;

  protected readonly deps: PageModelDependencies;
  private readonly request = new LatestRequest();
  private disposed = false;
  private started = false;
  private refreshCount: number | null = null;
  /** The page was cleared by Home's academy context rather than by a server answer. */
  private contextHold = false;

  constructor(deps: PageModelDependencies) {
    super();
    this.deps = deps;
  }

  /** Reads this page's resource. */
  protected abstract read(signal: AbortSignal): Promise<DetailResult<T>>;

  /** Commits a fresh page; `initial` when nothing was shown before. */
  protected accept(value: T, _initial: boolean): void {
    this.value = value;
  }

  /** Clears page-specific state along with the value. */
  protected cleared(): void {}

  start(): void {
    if (this.started || !this.active) return;
    this.started = true;
    if (this.phase === "loading" && !this.contextHold) void this.load();
  }

  retry(): void {
    if (!this.active || this.phase === "blocked" || this.contextHold) return;
    void this.load();
  }

  refresh(): void {
    if (!this.active || this.phase !== "ready" || this.refreshing) return;
    void this.quietRefresh();
  }

  /** Re-reads after a later flow (player, coupon, extension) changed something: in place when ready. */
  reload(): void {
    if (!this.active || this.phase === "blocked" || this.contextHold) return;
    if (this.phase === "ready") void this.quietRefresh();
    else void this.load();
  }

  /**
   * Home's academy context changed. A lost academy or one whose access is no longer active clears the page
   * without waiting for the server; a Home refresh refreshes in place. The first call only records the count.
   */
  setContext(context: AcademyContext): void {
    if (!this.active) return;
    const previous = this.refreshCount;
    this.refreshCount = context.refreshCount;
    if (this.phase === "blocked") return;
    if (context.known && !context.academy) {
      this.contextHold = true;
      this.clear("missing", LESSONS_MESSAGES.notConnected, null);
      return;
    }
    if (context.academy && context.academy.access !== "active") {
      this.contextHold = true;
      this.clear("unavailable", null, context.academy.access);
      return;
    }
    if (this.contextHold) {
      // Access returned: read again from scratch.
      this.contextHold = false;
      if (this.started) void this.load();
      return;
    }
    if (previous !== null && context.refreshCount !== previous && this.phase === "ready") void this.quietRefresh();
  }

  dispose(): void {
    this.disposed = true;
    this.request.cancel();
  }

  protected get active(): boolean {
    return !this.disposed && this.deps.scope.isActive;
  }

  private clear(phase: Exclude<PagePhase, "ready" | "loading">, error: string | null, reason: UnavailableReason | null): void {
    this.request.cancel();
    this.phase = phase;
    this.value = null;
    this.error = error;
    this.reason = reason;
    this.refreshing = false;
    this.refreshError = null;
    this.cleared();
    this.changed();
  }

  /** Applies a failure; returns `true` when it cleared the page (authorization), `false` otherwise. */
  private fail(result: Extract<DetailResult<T>, { ok: false }>): boolean {
    switch (result.error) {
      case "student_required":
        this.clear("blocked", lessonsMessageOf("student_required"), null);
        this.deps.onAccessLost?.();
        return true;
      case "not_found":
        this.clear("missing", null, null);
        return true;
      case "learning_unavailable":
        this.clear("unavailable", null, result.reason ?? "unavailable");
        this.deps.onAccessLost?.();
        return true;
      default:
        return false;
    }
  }

  private async load(): Promise<void> {
    const ticket = this.request.begin();
    this.phase = "loading";
    this.value = null;
    this.error = null;
    this.reason = null;
    this.refreshing = false;
    this.refreshError = null;
    this.cleared();
    this.changed();
    const result = await this.read(ticket.signal);
    if (!this.active || !ticket.isCurrent()) return;
    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (this.fail(result)) return;
      this.phase = "failed";
      this.error = this.failureMessage(result.error);
      this.changed();
      return;
    }
    this.accept(result.value, true);
    this.phase = "ready";
    this.changed();
  }

  private async quietRefresh(): Promise<void> {
    const ticket = this.request.begin();
    this.refreshing = true;
    this.refreshError = null;
    this.changed();
    const result = await this.read(ticket.signal);
    if (!this.active || !ticket.isCurrent()) return;
    this.refreshing = false;
    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (this.fail(result)) return;
      this.refreshError = this.failureMessage(result.error);
      this.changed();
      return;
    }
    this.accept(result.value, false);
    this.changed();
  }

  protected abstract failureMessage(error: string): string;
}

const messageOr = (error: string, fallback: string) =>
  error === "network" ? lessonsMessageOf("network") : error === "rate_limited" ? lessonsMessageOf("rate_limited") : fallback;

/** Where the unit page should scroll once it first shows: the remembered offset, a matching section, or the Continue lesson. */
export type UnitRestore =
  | Readonly<{ kind: "offset"; y: number }>
  | Readonly<{ kind: "lesson"; lessonId: string }>
  | Readonly<{ kind: "section"; sectionId: string }>;

/**
 * A unit page in the library's scope. The first visit opens the server's `expand` (and the path to the
 * Continue lesson) and scrolls to the Continue lesson; after that the student's own expansion and scroll
 * position are kept for this academy, unit and scope in `UnitMemory`, including across refreshes.
 * When `focusSectionId` is supplied (e.g. from Global Search), that section and its ancestors expand and
 * the page scrolls directly to it.
 */
export class UnitModel extends PageModel<UnitPage> {
  expanded: ReadonlySet<string> = new Set();
  /** Consumed by the view once the rows are laid out. */
  restore: UnitRestore | null = null;
  readonly unitId: string;
  readonly show: LessonScope;
  private readonly focusSectionId: string | null;
  private readonly memory: UnitMemory | null;
  private readonly key: string;

  constructor(deps: PageModelDependencies & Readonly<{ unitId: string; show: LessonScope; focusSectionId?: string | null; memory?: UnitMemory | null }>) {
    super(deps);
    this.unitId = deps.unitId;
    this.show = deps.show;
    this.focusSectionId = deps.focusSectionId ?? null;
    this.memory = deps.memory ?? null;
    this.key = UnitMemory.key(deps.academyId, deps.unitId, deps.show);
  }

  protected read(signal: AbortSignal) {
    return this.deps.service.unit({ scope: this.deps.scope, academyId: this.deps.academyId, unitId: this.unitId, show: this.show, signal });
  }

  protected failureMessage(error: string): string {
    return messageOr(error, PAGE_MESSAGES.unitFailed);
  }

  protected accept(value: UnitPage, initial: boolean): void {
    super.accept(value, initial);
    if (!initial) return;
    if (this.focusSectionId) {
      const sectionPath = pathToSection(value.children, this.focusSectionId);
      if (sectionPath) {
        const place = this.memory?.get(this.deps.scope, this.key);
        this.expanded = new Set([...(place?.expanded ?? value.expand), ...sectionPath]);
        this.restore = { kind: "section", sectionId: this.focusSectionId };
        this.memory?.save(this.deps.scope, this.key, { expanded: [...this.expanded], offset: 0 });
        return;
      }
    }
    const place = this.memory?.get(this.deps.scope, this.key);
    if (place) {
      this.expanded = new Set(place.expanded);
      this.restore = place.offset > 0 ? { kind: "offset", y: place.offset } : null;
      return;
    }
    const continueId = value.unit.continueLessonId;
    const continuePath = continueId ? pathTo(value.children, continueId) : null;
    this.expanded = new Set([...value.expand, ...(continuePath ?? [])]);
    this.restore = continueId && continuePath ? { kind: "lesson", lessonId: continueId } : null;
    this.memory?.save(this.deps.scope, this.key, { expanded: [...this.expanded], offset: 0 });
  }

  protected cleared(): void {
    this.expanded = new Set();
    this.restore = null;
    if (this.phase === "missing" || this.phase === "unavailable" || this.phase === "blocked") this.memory?.forgetAcademy(this.deps.academyId);
  }

  toggle(sectionId: string): void {
    if (!this.active || this.phase !== "ready") return;
    const next = new Set(this.expanded);
    if (next.has(sectionId)) next.delete(sectionId);
    else next.add(sectionId);
    this.expanded = next;
    this.memory?.save(this.deps.scope, this.key, { expanded: [...next] });
    this.changed();
  }

  /** The view applied (or dropped) the pending restore. */
  restored(): void {
    this.restore = null;
  }

  /** Remembers the scroll position (not a render change). */
  saveOffset(y: number): void {
    if (!this.active || this.phase !== "ready") return;
    this.memory?.save(this.deps.scope, this.key, { offset: Math.max(0, y) });
  }
}

/** A lesson's detail page (no scope parameter). */
export class LessonModel extends PageModel<LessonPage> {
  readonly lessonId: string;

  constructor(deps: PageModelDependencies & Readonly<{ lessonId: string }>) {
    super(deps);
    this.lessonId = deps.lessonId;
  }

  protected read(signal: AbortSignal) {
    return this.deps.service.lesson({ scope: this.deps.scope, academyId: this.deps.academyId, lessonId: this.lessonId, signal });
  }

  protected failureMessage(error: string): string {
    return messageOr(error, PAGE_MESSAGES.lessonFailed);
  }
}
