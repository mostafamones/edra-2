import type { AcademiesFailure, AcademiesService, AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { ACADEMY_MESSAGES } from "../academy/messages.ts";
import { ALL_ACADEMIES, sameSelection, type HomeSelection } from "./selection.ts";

/**
 * - `loading`: reading the connected academies.
 * - `ready`: at least one academy; `selection` (one academy with its `detail`, or All academies) is shown.
 * - `empty`: no connected academy; empty Home with the first-academy actions and no tabs.
 * - `failed`: the list couldn't be read; Try again.
 * - `blocked`: not a student account, or the login number is unverified; Sign out.
 */
export type HomePhase = "loading" | "ready" | "empty" | "failed" | "blocked";

export type DetailState =
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "ready"; detail: AcademyDetail }>
  | Readonly<{ status: "failed"; message: string; gone: boolean }>;

export type HomeModelDependencies = Readonly<{
  service: AcademiesService;
  /** The signed-in account. Home is mounted per account, and stops committing once it ends. */
  scope: AccountScope;
  /** What to open: the academy just joined, or the last choice this session. Else the first listed academy. */
  preferred: HomeSelection | null;
  /** Remembers the choice for this signed-in session (memory only). */
  onSelect?: (selection: HomeSelection) => void;
}>;

function messageOf(error: AcademiesFailure): string {
  switch (error) {
    case "network":
      return ACADEMY_MESSAGES.network;
    case "rate_limited":
      return ACADEMY_MESSAGES.rateLimited;
    case "student_required":
      return ACADEMY_MESSAGES.studentRequired;
    case "phone_unverified":
      return ACADEMY_MESSAGES.phoneUnverified;
    case "not_connected":
      return ACADEMY_MESSAGES.notConnected;
    default:
      return ACADEMY_MESSAGES.loadFailed;
  }
}

const isBlocking = (error: AcademiesFailure) => error === "student_required" || error === "phone_unverified";

/**
 * Home's academy context for one signed-in account: the connected list for the selector, the selection (one
 * academy or All academies) and the selected academy's access and current-year record. A newer selection,
 * reload or refresh supersedes older answers, and an answer for another academy or an ended account is
 * dropped, so one academy's record never shows under another and nothing reaches the next account.
 */
export class HomeModel extends Model {
  phase: HomePhase = "loading";
  academies: readonly ConnectedAcademy[] = [];
  selection: HomeSelection | null = null;
  detail: DetailState = { status: "loading" };
  error: string | null = null;
  /** A pull-to-refresh is in flight; the current view stays. */
  refreshing = false;
  /** The last refresh failed while the current view stays valid. Cleared by the next load or refresh. */
  refreshError: string | null = null;
  /** Increments after every successful refresh, so Home's content and tabs reload with it. */
  refreshCount = 0;

  private readonly deps: HomeModelDependencies;
  private readonly listRequest = new LatestRequest();
  private readonly detailRequest = new LatestRequest();
  private preferred: HomeSelection | null;
  private started = false;
  private disposed = false;

  constructor(deps: HomeModelDependencies) {
    super();
    this.deps = deps;
    this.preferred = deps.preferred;
  }

  /** The selected academy, or `null` for All academies. */
  get selected(): ConnectedAcademy | null {
    const selection = this.selection;
    if (selection?.kind !== "academy") return null;
    return this.academies.find((academy) => academy.id === selection.academyId) ?? null;
  }

  /** Offer All academies only when there is more than one academy. */
  get offersAll(): boolean {
    return this.academies.length > 1;
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    void this.load();
  }

  /** Reload the list (failed or gone), or the selected academy's details. */
  retry(): void {
    if (this.disposed) return;
    if (this.phase === "failed" || (this.detail.status === "failed" && this.detail.gone)) {
      void this.load();
    } else if (this.phase === "ready" && this.detail.status === "failed" && this.selection?.kind === "academy") {
      void this.loadDetail(this.selection.academyId);
    }
  }

  /**
   * Re-read the academy list from scratch: Home's content reported that the selected academy is gone or the
   * account lost authority. The list settles the selection, empties Home or blocks the account.
   */
  reload(): void {
    if (this.disposed || !this.started) return;
    void this.load();
  }

  select(selection: HomeSelection): void {
    if (this.disposed || this.phase !== "ready") return;
    if (selection.kind === "all" ? !this.offersAll : !this.academies.some((academy) => academy.id === selection.academyId)) return;
    if (this.selection && sameSelection(selection, this.selection) && this.detail.status !== "failed") return;
    // A deliberate choice supersedes a refresh in flight.
    if (this.refreshing) this.listRequest.cancel();
    this.refreshing = false;
    this.preferred = selection;
    this.selection = selection;
    this.refreshError = null;
    this.deps.onSelect?.(selection);
    if (selection.kind === "academy") {
      void this.loadDetail(selection.academyId);
    } else {
      this.detailRequest.cancel();
      this.detail = { status: "loading" };
      this.changed();
    }
  }

  /**
   * Pull-to-refresh: re-read the list and the selected academy without replacing the current view. The
   * selection stays while it is still listed. A failure keeps the view with an inline warning; losing
   * authority (staff account, unverified number) clears it.
   */
  refresh(): void {
    if (this.disposed || this.phase !== "ready" || this.refreshing) return;
    void this.quietRefresh();
  }

  dispose(): void {
    this.disposed = true;
    this.listRequest.cancel();
    this.detailRequest.cancel();
  }

  private get active(): boolean {
    return !this.disposed && this.deps.scope.isActive;
  }

  private block(error: AcademiesFailure): void {
    this.phase = "blocked";
    this.error = messageOf(error);
    this.academies = [];
    this.selection = null;
    this.detail = { status: "loading" };
    this.refreshing = false;
    this.refreshError = null;
    this.detailRequest.cancel();
  }

  /** The preferred selection if it is still valid for `academies`, else All academies (when more than one) or the only academy. */
  private choose(academies: readonly ConnectedAcademy[], preferred: HomeSelection | null): HomeSelection {
    if (preferred?.kind === "all" && academies.length > 1) return ALL_ACADEMIES;
    const match = preferred?.kind === "academy" ? academies.find((academy) => academy.id === preferred.academyId) : undefined;
    if (match) return { kind: "academy", academyId: match.id };
    return academies.length > 1 ? ALL_ACADEMIES : { kind: "academy", academyId: academies[0]!.id };
  }

  private async load(): Promise<void> {
    const ticket = this.listRequest.begin();
    this.detailRequest.cancel();
    this.phase = "loading";
    this.error = null;
    this.refreshing = false;
    this.refreshError = null;
    this.changed();
    const result = await this.deps.service.list({ scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent()) return;
    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (isBlocking(result.error)) this.block(result.error);
      else {
        this.phase = "failed";
        this.error = messageOf(result.error);
      }
      this.changed();
      return;
    }
    this.academies = result.value;
    if (result.value.length === 0) {
      this.selection = null;
      this.phase = "empty";
      this.changed();
      return;
    }
    this.selection = this.choose(result.value, this.preferred);
    if (this.preferred && !sameSelection(this.preferred, this.selection)) this.deps.onSelect?.(this.selection);
    this.preferred = this.selection;
    this.phase = "ready";
    if (this.selection.kind === "academy") void this.loadDetail(this.selection.academyId);
    else {
      this.detail = { status: "loading" };
      this.changed();
    }
  }

  private async loadDetail(academyId: string): Promise<void> {
    const ticket = this.detailRequest.begin();
    this.detail = { status: "loading" };
    this.changed();
    const result = await this.deps.service.detail(academyId, { scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent() || !this.isSelected(academyId)) return;
    if (result.ok) {
      this.detail = { status: "ready", detail: result.value };
    } else {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (isBlocking(result.error)) this.block(result.error);
      else this.detail = { status: "failed", message: messageOf(result.error), gone: result.error === "not_connected" };
    }
    this.changed();
  }

  private isSelected(academyId: string): boolean {
    return this.selection?.kind === "academy" && this.selection.academyId === academyId;
  }

  private async quietRefresh(): Promise<void> {
    const ticket = this.listRequest.begin();
    this.refreshing = true;
    this.refreshError = null;
    this.changed();
    const list = await this.deps.service.list({ scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent()) return;
    if (!list.ok) {
      if (list.error === "cancelled" || list.error === "unauthenticated") return;
      if (isBlocking(list.error)) this.block(list.error);
      else {
        this.refreshing = false;
        this.refreshError = messageOf(list.error);
      }
      this.changed();
      return;
    }
    this.academies = list.value;
    if (list.value.length === 0) {
      this.detailRequest.cancel();
      this.selection = null;
      this.phase = "empty";
      this.refreshing = false;
      this.changed();
      return;
    }
    const current = this.selection;
    const next = this.choose(list.value, current);
    const kept = current !== null && sameSelection(current, next);
    this.selection = next;
    if (next.kind === "all") {
      this.refreshing = false;
      this.refreshCount += 1;
      this.changed();
      return;
    }
    if (!kept) {
      // Keep the session in sync if a new invitation temporarily replaces Home.
      this.preferred = next;
      this.deps.onSelect?.(next);
      this.refreshing = false;
      this.refreshCount += 1;
      void this.loadDetail(next.academyId);
      return;
    }
    const detailTicket = this.detailRequest.begin();
    const detail = await this.deps.service.detail(next.academyId, { scope: this.deps.scope, signal: detailTicket.signal });
    if (!this.active || !detailTicket.isCurrent() || !this.isSelected(next.academyId)) return;
    this.refreshing = false;
    if (detail.ok) {
      this.detail = { status: "ready", detail: detail.value };
      this.refreshCount += 1;
    } else if (detail.error === "cancelled" || detail.error === "unauthenticated") {
      return;
    } else if (isBlocking(detail.error)) {
      this.block(detail.error);
    } else if (detail.error === "not_connected") {
      this.detail = { status: "failed", message: messageOf(detail.error), gone: true };
    } else {
      this.refreshError = messageOf(detail.error);
    }
    this.changed();
  }
}
